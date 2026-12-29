import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  ChevronLeft,
  Flashlight,
  Clock,
  Keyboard,
  ShieldAlert,
  Upload,
  User as UserIcon,
} from 'lucide-react';
import type { Student } from '../../types';
import type {
  AttendanceConfig,
  AttendanceOperatorContext,
  AttendanceRecord,
  AttendanceScanResult,
} from '../../types/attendance';
import { getLocalDateKey, isWorkingDay } from '../../utils/attendanceCore';
import {
  createQrScanGate,
  playScanFeedback,
  resumeScanAudio,
  scanFeedbackKind,
} from '../../utils/attendanceScanFeedback';
import { hasValidStudentPhoto } from '../../utils/photoUtils';

interface AttendanceScannerPanelProps {
  students: Student[];
  records: AttendanceRecord[];
  config: AttendanceConfig;
  operator: AttendanceOperatorContext;
  schoolName: string;
  cameraOnly?: boolean;
  onExitCamera?: () => void;
  onScanPayload: (params: {
    rawPayload: string;
    source: 'qr_camera' | 'qr_usb' | 'qr_image' | 'qr_manual';
    dateKey: string;
    allowHolidayOverride: boolean;
  }) => Promise<AttendanceScanResult>;
}

const DECODE_MAX_WIDTH = 640;
const BANNER_HIDE_MS = 4200;
const NON_CAMERA_COOLDOWN_MS = 4000;

type BarcodeDetectorLike = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
};

function createQrDetector(): BarcodeDetectorLike | null {
  const Ctor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike }).BarcodeDetector;
  if (!Ctor) return null;
  try {
    return new Ctor({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

function duplicateBannerDetail(result: Extract<AttendanceScanResult, { ok: false }>): string {
  const recorded = result.existingRecord;
  if (recorded?.markedTimeLocal) {
    const status = String(recorded.status || '').toUpperCase();
    return status
      ? `Already marked ${status} at ${recorded.markedTimeLocal}`
      : `Already marked at ${recorded.markedTimeLocal}`;
  }
  return result.message;
}

export const AttendanceScannerPanel: React.FC<AttendanceScannerPanelProps> = ({
  students,
  records,
  config,
  operator,
  schoolName,
  cameraOnly = false,
  onExitCamera,
  onScanPayload,
}) => {
  const todayKey = useMemo(
    () => getLocalDateKey(new Date(), config.timezone),
    [config.timezone]
  );
  const [chosenDateKey, setSelectedDateKey] = useState<string>(todayKey);
  const selectedDateKey = cameraOnly ? todayKey : chosenDateKey;
  const [allowHolidayOverride, setAllowHolidayOverride] = useState<boolean>(false);

  // Camera state — permission requested ONLY when user clicks "Start Camera"
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraStarting, setCameraStarting] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string>('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraRequestVersion = useRef(0);
  const rafRef = useRef<number | null>(null);
  const scanGateRef = useRef(createQrScanGate());
  const lastAcceptedAtRef = useRef<Map<string, number>>(new Map());
  const inFlightPayloadsRef = useRef<Set<string>>(new Set());
  const detectorRef = useRef<BarcodeDetectorLike | null>(null);
  const decodeBusyRef = useRef(false);
  const frameCountRef = useRef(0);
  const bannerTimerRef = useRef<number | null>(null);

  // Input channels
  const [usbInput, setUsbInput] = useState<string>('');
  const [manualInput, setManualInput] = useState<string>('');
  const [imageStatus, setImageStatus] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [lastResult, setLastResult] = useState<AttendanceScanResult | null>(null);
  const [scanBanner, setScanBanner] = useState<AttendanceScanResult | null>(null);

  const clearBannerTimer = useCallback(() => {
    if (bannerTimerRef.current !== null) {
      window.clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
  }, []);

  const showScanBanner = useCallback((result: AttendanceScanResult) => {
    clearBannerTimer();
    setScanBanner(result);
    bannerTimerRef.current = window.setTimeout(() => {
      setScanBanner(null);
      bannerTimerRef.current = null;
    }, BANNER_HIDE_MS);
  }, [clearBannerTimer]);

  useEffect(() => () => clearBannerTimer(), [clearBannerTimer]);

  const dayInfo = useMemo(
    () => isWorkingDay(selectedDateKey, config),
    [selectedDateKey, config]
  );

  const studentById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);

  const recentScans = useMemo(
    () =>
      records
        .filter((r) => r.dateKey === selectedDateKey && r.source.startsWith('qr_'))
        .slice(0, 12),
    [records, selectedDateKey]
  );

  const stopCamera = useCallback(() => {
    cameraRequestVersion.current += 1;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  useEffect(() => {
    const onVisibility = () => { if (document.hidden && streamRef.current) stopCamera(); };
    const onPause = () => { if (streamRef.current) stopCamera(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('scholarcard-app-paused', onPause);
    window.addEventListener('pagehide', stopCamera);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('scholarcard-app-paused', onPause);
      window.removeEventListener('pagehide', stopCamera);
      stopCamera();
    };
  }, [stopCamera]);

  const submitScan = useCallback(
    async (rawPayload: string, source: 'qr_camera' | 'qr_usb' | 'qr_image' | 'qr_manual') => {
      if (cameraOnly && source !== 'qr_camera') return;
      const cleaned = rawPayload.trim();
      if (!cleaned) return;
      if (inFlightPayloadsRef.current.has(cleaned)) return;
      if (source !== 'qr_camera') {
        const lastAt = lastAcceptedAtRef.current.get(cleaned) || 0;
        if (lastAt && Date.now() - lastAt < NON_CAMERA_COOLDOWN_MS) return;
        lastAcceptedAtRef.current.set(cleaned, Date.now());
      }

      inFlightPayloadsRef.current.add(cleaned);
      setIsProcessing(true);
      if (!cameraOnly) {
        setLastResult({
          ok: false,
          code: 'STORAGE_ERROR',
          message: 'QR detected. Marking attendance…',
        });
      }
      try {
        const result = await onScanPayload({
          rawPayload: cleaned,
          source,
          dateKey: selectedDateKey,
          allowHolidayOverride: !cameraOnly && allowHolidayOverride,
        });
        setLastResult(result);
        if (cameraOnly) {
          showScanBanner(result);
        }
        playScanFeedback(scanFeedbackKind(result));
      } catch (err) {
        const failed: AttendanceScanResult = {
          ok: false,
          code: 'STORAGE_ERROR',
          message: err instanceof Error ? err.message : 'Attendance could not be saved. Check your connection and try again.',
        };
        setLastResult(failed);
        if (cameraOnly) showScanBanner(failed);
        playScanFeedback('error');
      } finally {
        inFlightPayloadsRef.current.delete(cleaned);
        setIsProcessing(inFlightPayloadsRef.current.size > 0);
      }
    },
    [allowHolidayOverride, cameraOnly, onScanPayload, selectedDateKey, showScanBanner]
  );

  const startCamera = useCallback(async () => {
    void resumeScanAudio();
    setCameraError('');
    setCameraStarting(true);
    const version = ++cameraRequestVersion.current;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(cameraOnly ? 'Camera is unavailable. Open this page in a supported browser with camera access enabled.' : 'Camera API is unavailable on this browser. Use USB scanner, image upload, or manual input.');
      setCameraStarting(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, min: 15 },
        },
        audio: false,
      });
      if (cameraRequestVersion.current !== version || document.hidden) { stream.getTracks().forEach(track => track.stop()); setCameraStarting(false); return; }
      streamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      const capabilities = track?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
      setTorchSupported(Boolean(capabilities?.torch));
      setCameraActive(true);
      setCameraStarting(false);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Camera permission denied';
      setCameraError(cameraOnly ? `Could not open camera: ${message}. Enable camera permissions and try again.` : `Could not open camera: ${message}. You can still use USB wedge, image upload, or manual entry.`);
      setCameraStarting(false);
      stopCamera();
    }
  }, [cameraOnly, stopCamera]);

  useEffect(() => {
    if (!cameraOnly) return;
    void startCamera();
  }, [cameraOnly, startCamera]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  useEffect(() => {
    if (!cameraActive) return;
    let cancelled = false;
    detectorRef.current = createQrDetector();

    const acceptPayload = (payload: string) => {
      const now = Date.now();
      const decision = scanGateRef.current.shouldAccept(payload, now);
      scanGateRef.current.noteVisible(payload, now);
      if (inFlightPayloadsRef.current.has(payload)) return;
      if (!decision.accept) return;
      scanGateRef.current.markAccepted(payload, now);
      void submitScan(payload, 'qr_camera');
    };

    const noteEmptyFrame = () => {
      scanGateRef.current.noteEmpty(Date.now());
    };

    const decodeWithJsQr = (video: HTMLVideoElement, canvas: HTMLCanvasElement) => {
      const scale = Math.min(1, DECODE_MAX_WIDTH / video.videoWidth);
      const width = Math.max(1, Math.round(video.videoWidth * scale));
      const height = Math.max(1, Math.round(video.videoHeight * scale));
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, width, height);
      const crop = 0.78;
      const sx = Math.floor(width * (1 - crop) / 2);
      const sy = Math.floor(height * (1 - crop) / 2);
      const sw = Math.max(1, Math.floor(width * crop));
      const sh = Math.max(1, Math.floor(height * crop));
      const imageData = ctx.getImageData(sx, sy, sw, sh);
      frameCountRef.current += 1;
      const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: frameCountRef.current % 5 === 0 ? 'attemptBoth' : 'dontInvert',
      });
      if (decoded?.data) acceptPayload(decoded.data);
      else noteEmptyFrame();
    };

    const tick = () => {
      if (cancelled) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState >= video.HAVE_ENOUGH_DATA && video.videoWidth > 0 && !decodeBusyRef.current) {
        const detector = detectorRef.current;
        if (detector) {
          decodeBusyRef.current = true;
          void detector.detect(video).then((codes) => {
            const value = codes.find((code) => code.rawValue)?.rawValue;
            if (value) acceptPayload(value);
            else decodeWithJsQr(video, canvas);
          }).catch(() => {
            detectorRef.current = null;
            decodeWithJsQr(video, canvas);
          }).finally(() => {
            decodeBusyRef.current = false;
          });
        } else {
          decodeWithJsQr(video, canvas);
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [cameraActive, submitScan]);

  const handleUsbKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = usbInput.trim();
      setUsbInput('');
      if (val) {
        void submitScan(val, 'qr_usb');
      }
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = manualInput.trim();
    if (!val) return;
    void submitScan(val, 'qr_manual');
    setManualInput('');
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImageStatus('Decoding QR image locally...');
    try {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Invalid image file'));
        img.src = objectUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(objectUrl);
        throw new Error('Canvas unavailable');
      }
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(objectUrl);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
        inversionAttempts: 'attemptBoth',
      });
      if (!decoded || !decoded.data) {
        setImageStatus('No readable QR code found in that image.');
        return;
      }
      setImageStatus('QR code decoded. Verifying token...');
      await submitScan(decoded.data, 'qr_image');
      setImageStatus('');
    } catch (err) {
      setImageStatus(err instanceof Error ? err.message : 'Failed to read image.');
    }
  };

  const scannedToday = records.filter((record) => record.dateKey === selectedDateKey && (record.status === 'present' || record.status === 'late')).length;
  const dateLabel = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(new Date());
  const classHint = students[0]?.classGrade ? ('Class ' + students[0].classGrade.replace(/\s*-\s*/g, '-')) : 'Class';

  if (cameraOnly) {
    return (
      <div className="teacher-scanner attendance-scanner" onPointerDown={() => void resumeScanAudio()}>
        <input type="date" value={selectedDateKey} readOnly className="teacher-scanner-stop" aria-hidden="true" tabIndex={-1} />
        {cameraActive ? (
          <video ref={videoRef} playsInline muted className="teacher-scanner-video" />
        ) : (
          <div className="teacher-scanner-fallback">
            <div>
              <p>{cameraError || (cameraStarting ? 'Camera is starting…' : 'Camera is ready to start.')}</p>
              {(!cameraStarting || cameraError) && <button type="button" className="teacher-scanner-start" onClick={() => void startCamera()}>Start Camera</button>}
            </div>
          </div>
        )}
        <div className="teacher-scanner-capsule">
          <button type="button" aria-label="Back" onClick={() => onExitCamera?.()}><ChevronLeft size={20} /></button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <strong>{classHint} · QR Scanner</strong>
            <small>{dateLabel}</small>
          </div>
          {torchSupported && (
            <button type="button" aria-label={torchOn ? 'Turn flashlight off' : 'Turn flashlight on'} onClick={() => void toggleTorch()}>
              <Flashlight size={18} />
            </button>
          )}
          {cameraActive ? (
            <button type="button" className="teacher-scanner-stopcam" onClick={stopCamera}>Stop Camera</button>
          ) : null}
        </div>
        <div className="teacher-scanner-frame">
          <div className="teacher-scanner-brackets">
            <span /><span /><span /><span />
            {cameraActive && <div className="teacher-scanner-line" />}
          </div>
        </div>
        {scanBanner?.ok && scanBanner.student && (
          <div className="teacher-scanner-banner teacher-scanner-banner-success" role="status">
            <span className="teacher-scanner-banner-icon" aria-hidden="true">✓</span>
            <div>
              <strong>{scanBanner.status === 'late' ? 'Marked Late' : 'Marked Present'} · {scanBanner.student.name} (Roll {scanBanner.student.rollNo || '—'})</strong>
              <small>{scannedToday} of {students.length} scanned</small>
            </div>
          </div>
        )}
        {scanBanner && !scanBanner.ok && scanBanner.code === 'DUPLICATE_SCAN' && (
          <div className="teacher-scanner-banner teacher-scanner-banner-duplicate" role="alert">
            <span className="teacher-scanner-banner-icon" aria-hidden="true">!</span>
            <div>
              <strong>
                Already marked today
                {scanBanner.student ? ` · ${scanBanner.student.name} (Roll ${scanBanner.student.rollNo || '—'})` : ''}
              </strong>
              <small>{duplicateBannerDetail(scanBanner)}</small>
            </div>
          </div>
        )}
        {scanBanner && !scanBanner.ok && scanBanner.code !== 'DUPLICATE_SCAN' && scanBanner.message !== 'QR detected. Marking attendance…' && (
          <div className="teacher-scanner-banner teacher-scanner-banner-error" role="alert">
            <span className="teacher-scanner-banner-icon" aria-hidden="true">!</span>
            <div>
              <strong>{scanBanner.message}</strong>
            </div>
          </div>
        )}
        <canvas ref={canvasRef} className="hidden" />
      </div>
    );
  }

  return (
    <div className="attendance-scanner min-w-0 space-y-4">
      {/* Scanner Context Bar */}
      <div className="bg-white border border-[#E3E7EB] rounded-[12px] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4 text-xs text-[#536477]">
          <label className="inline-flex items-center gap-2 font-medium text-[#202B38]">
            <span>Date</span>
            <input
              type="date"
              value={selectedDateKey}
              readOnly={cameraOnly}
              onChange={(e) => setSelectedDateKey(e.target.value)}
              className="h-8 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38] focus:outline-none focus:border-[#24364B]"
            />
          </label>
          <span className="tabular-nums">
            {config.timezone} · Entry {config.entryStartTime} · Late after {config.lateCutoffTime}
          </span>
          <span className={dayInfo.isWorking ? 'text-[#25845A] font-medium' : 'text-[#C18A38] font-medium'}>
            {dayInfo.isHoliday ? dayInfo.reason : dayInfo.calendarType === 'exam' ? `Exam · ${dayInfo.calendarLabel}` : dayInfo.calendarType === 'half_day' ? `Half-Day · ${dayInfo.calendarLabel}` : dayInfo.isWorking ? 'Working day' : dayInfo.reason}
          </span>
        </div>

        {!cameraOnly && !dayInfo.isWorking && (
          <label className="inline-flex items-center gap-2 text-xs text-[#202B38] font-medium select-none cursor-pointer">
            <input
              type="checkbox"
              checked={allowHolidayOverride}
              onChange={(e) => setAllowHolidayOverride(e.target.checked)}
              className="rounded border-[#E3E7EB] text-[#24364B]"
            />
            <span>Allow scan on holiday / non-working day</span>
          </label>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Input Channels */}
        <div className="lg:col-span-7 min-w-0 space-y-4">
          {/* Device Camera Scanner */}
          <div className="bg-white border border-[#E3E7EB] rounded-[12px] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E3E7EB] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#202B38]">Device Camera QR Scanner</h3>
                <p className="text-[11px] text-[#75808C]">
                  {cameraOnly ? 'Scan the QR code on the back of a student ID card. Attendance is recorded for today only.' : 'Camera permission is requested only when you click Start Camera.'}
                </p>
              </div>
              {cameraActive ? (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-[#C44949] hover:bg-[#b03c3c] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <CameraOff className="w-3.5 h-3.5" />
                  <span>Stop Camera</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Start Camera</span>
                </button>
              )}
            </div>

            <div className="p-4">
              {cameraError && (
                <div className="mb-3 p-3 rounded-lg bg-[#FDF2F2] border border-[#F5C6C6] text-xs text-[#C44949] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{cameraError}</span>
                </div>
              )}

              <div className="relative bg-[#151E28] rounded-[10px] overflow-hidden aspect-square sm:aspect-video flex items-center justify-center">
                {cameraActive ? (
                  <>
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="w-[68%] max-w-56 aspect-square border-2 border-white/85 rounded-2xl shadow-[0_0_0_999px_rgba(8,16,14,0.28)]" />
                    </div>
                    {lastResult?.ok && (
                      <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl bg-[#166a58] text-white px-3 py-2.5 flex items-center gap-2 shadow-lg">
                        <CheckCircle2 className="w-5 h-5 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm font-bold truncate">{lastResult.student.name}</p>
                          <p className="text-[11px] text-white/85">
                            {lastResult.status === 'late' ? 'Marked late' : 'Marked present'} · {lastResult.record.markedTimeLocal}
                          </p>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-center px-6 py-8 text-white/75 space-y-2">
                    <Camera className="w-8 h-8 mx-auto text-white/50" />
                    <p className="text-xs font-medium">Camera standby — privacy protected</p>
                    <p className="text-[11px] text-white/55">
                      Hold the back of the student ID card inside the viewfinder after starting.
                    </p>
                  </div>
                )}
              </div>
              <canvas ref={canvasRef} className="hidden" />
            </div>
          </div>

          {/* Alternate input channels are reserved for school administration. */}
          {!cameraOnly && <div className="bg-white border border-[#E3E7EB] rounded-[12px] p-4 space-y-4">
            {/* USB Keyboard Wedge */}
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-[#202B38] mb-1.5">
                <Keyboard className="w-3.5 h-3.5 text-[#536477]" />
                <span>USB Barcode / QR Wedge Scanner</span>
              </label>
              <input
                type="text"
                value={usbInput}
                onChange={(e) => setUsbInput(e.target.value)}
                onKeyDown={handleUsbKeyDown}
                placeholder="Click here and scan with USB scanner (presses Enter automatically)..."
                aria-label="USB keyboard-wedge QR input"
                autoComplete="off"
                className="w-full h-9 px-3 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs font-mono text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:bg-white focus:border-[#24364B]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#E3E7EB]">
              {/* Image Upload Decode */}
              <div>
                <p className="flex items-center gap-1.5 text-xs font-semibold text-[#202B38] mb-1.5">
                  <Upload className="w-3.5 h-3.5 text-[#536477]" />
                  <span>Upload QR Image</span>
                </p>
                <label className="flex items-center justify-center h-9 px-3 rounded-lg border border-dashed border-[#B7C2CE] bg-[#F5F6F7] hover:bg-[#EDF0F3] text-xs font-medium text-[#24364B] cursor-pointer transition-colors">
                  <span>Choose PNG / JPG Card Back</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleImageUpload(e)}
                    className="sr-only"
                  />
                </label>
                {imageStatus && (
                  <p className="text-[11px] text-[#536477] mt-1">{imageStatus}</p>
                )}
              </div>

              {/* Manual Fallback */}
              <form onSubmit={handleManualSubmit}>
                <label className="block text-xs font-semibold text-[#202B38] mb-1.5">
                  Manual Token / Payload Fallback
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={manualInput}
                    onChange={(e) => setManualInput(e.target.value)}
                    placeholder="ANIVEX:ATTENDANCE:1:..."
                    aria-label="Manual QR payload"
                    autoComplete="off"
                    className="flex-1 min-w-0 h-9 px-3 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs font-mono text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:bg-white focus:border-[#24364B]"
                  />
                  <button
                    type="submit"
                    disabled={isProcessing || !manualInput.trim()}
                    className="h-9 px-3 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Verify
                  </button>
                </div>
              </form>
            </div>
          </div>}
        </div>

        {/* Right: Immediate Verification Result + Recent Scans */}
        <div className="lg:col-span-5 min-w-0 space-y-4">
          <div className="bg-white border border-[#E3E7EB] rounded-[12px] p-4 min-h-[210px] flex flex-col justify-center">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#75808C] mb-3">
              Latest Scan Verification · Operator Only
            </p>

            {!lastResult ? (
              <div className="py-6 text-center space-y-1">
                <p className="text-sm font-semibold text-[#202B38]">Ready to scan</p>
                <p className="text-xs text-[#75808C]">
                  Authorized operator: {operator.email} · {schoolName}
                </p>
              </div>
            ) : lastResult.ok ? (
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  {hasValidStudentPhoto(lastResult.student.photoUrl) ? (
                    <img
                      src={lastResult.student.photoUrl}
                      alt={lastResult.student.name}
                      className="w-16 h-20 rounded-lg object-cover border border-[#E3E7EB] shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-20 rounded-lg bg-[#F0F2F4] border border-[#E3E7EB] flex items-center justify-center shrink-0">
                      <UserIcon className="w-6 h-6 text-[#75808C]" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 ${
                          lastResult.status === 'late' ? 'text-[#C18A38]' : 'text-[#25845A]'
                        }`}
                      />
                      <span className={lastResult.status === 'late' ? 'text-[#C18A38]' : 'text-[#25845A]'}>
                        {lastResult.status === 'late' ? 'MARKED LATE' : 'MARKED PRESENT'}
                      </span>
                    </div>
                    <h4 className="text-base font-bold text-[#202B38] mt-1 truncate">
                      {lastResult.student.name}
                    </h4>
                    <p className="text-xs text-[#536477]">
                      Class {lastResult.student.classGrade}
                      {lastResult.student.section ? ` - ${lastResult.student.section}` : ''} · Roll{' '}
                      {lastResult.student.rollNo || '—'}
                    </p>
                    <p className="text-xs tabular-nums text-[#75808C] mt-1">
                      <Clock className="w-3 h-3 inline mr-1 -mt-0.5" />
                      {lastResult.record.markedTimeLocal} ({lastResult.record.dateKey})
                    </p>
                  </div>
                </div>
              </div>
            ) : lastResult.message === 'QR detected. Marking attendance…' ? (
              <p className="text-sm font-semibold text-[#25845A] py-6 text-center">
                QR detected. Marking attendance…
              </p>
            ) : (
              <div className="space-y-3">
                <div className="flex items-start gap-2.5 text-[#C44949]">
                  <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold uppercase tracking-wide">
                      {lastResult.code.replace(/_/g, ' ')}
                    </p>
                    <p className="text-xs text-[#202B38] mt-1">{lastResult.message}</p>
                  </div>
                </div>
                {lastResult.student && (
                  <div className="pt-2 border-t border-[#E3E7EB] flex items-center gap-3">
                    {hasValidStudentPhoto(lastResult.student.photoUrl) ? (
                      <img
                        src={lastResult.student.photoUrl}
                        alt={lastResult.student.name}
                        className="w-10 h-12 rounded-md object-cover border border-[#E3E7EB] shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-12 rounded-md bg-[#F0F2F4] border border-[#E3E7EB] flex items-center justify-center shrink-0">
                        <UserIcon className="w-4 h-4 text-[#75808C]" />
                      </div>
                    )}
                    <div className="min-w-0 text-xs">
                      <p className="font-semibold text-[#202B38] truncate">
                        {lastResult.student.name}
                      </p>
                      <p className="text-[#75808C]">
                        Class {lastResult.student.classGrade}
                        {lastResult.student.section ? ` - ${lastResult.student.section}` : ''} · Roll{' '}
                        {lastResult.student.rollNo || '—'}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Recent Verified Scans */}
          <div className="bg-white border border-[#E3E7EB] rounded-[12px] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E3E7EB] flex items-center justify-between">
              <h3 className="text-xs font-bold text-[#202B38]">
                Recent QR Scans ({selectedDateKey})
              </h3>
              <span className="text-[11px] tabular-nums text-[#75808C]">
                {recentScans.length} shown
              </span>
            </div>
            {recentScans.length === 0 ? (
              <p className="p-4 text-xs text-[#75808C]">No QR scans recorded for this date yet.</p>
            ) : (
              <ul className="divide-y divide-[#E3E7EB] max-h-[300px] overflow-y-auto">
                {recentScans.map((rec) => {
                  const st = studentById.get(rec.studentId);
                  return (
                    <li key={rec.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#202B38] truncate">
                          {st?.name || rec.studentId}
                        </p>
                        <p className="text-[11px] text-[#75808C]">
                          {rec.classKey} · {rec.source.replace('qr_', '').toUpperCase()}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p
                          className={`font-semibold uppercase text-[11px] ${
                            rec.status === 'late' ? 'text-[#C18A38]' : 'text-[#25845A]'
                          }`}
                        >
                          {rec.status}
                        </p>
                        <p className="text-[11px] tabular-nums text-[#75808C]">
                          {rec.markedTimeLocal}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
