import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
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
import { hasValidStudentPhoto } from '../../utils/photoUtils';

interface AttendanceScannerPanelProps {
  students: Student[];
  records: AttendanceRecord[];
  config: AttendanceConfig;
  operator: AttendanceOperatorContext;
  schoolName: string;
  cameraOnly?: boolean;
  onScanPayload: (params: {
    rawPayload: string;
    source: 'qr_camera' | 'qr_usb' | 'qr_image' | 'qr_manual';
    dateKey: string;
    allowHolidayOverride: boolean;
  }) => Promise<AttendanceScanResult>;
}

const SCAN_DEBOUNCE_MS = 2500;

export const AttendanceScannerPanel: React.FC<AttendanceScannerPanelProps> = ({
  students,
  records,
  config,
  operator,
  schoolName,
  cameraOnly = false,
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
  const [cameraError, setCameraError] = useState<string>('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraRequestVersion = useRef(0);
  const rafRef = useRef<number | null>(null);
  const lastDecodedRef = useRef<{ payload: string; at: number }>({ payload: '', at: 0 });
  const isSubmittingRef = useRef<boolean>(false);

  // Input channels
  const [usbInput, setUsbInput] = useState<string>('');
  const [manualInput, setManualInput] = useState<string>('');
  const [imageStatus, setImageStatus] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [lastResult, setLastResult] = useState<AttendanceScanResult | null>(null);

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
      if (isSubmittingRef.current) return;

      isSubmittingRef.current = true;
      setIsProcessing(true);
      try {
        const result = await onScanPayload({
          rawPayload: cleaned,
          source,
          dateKey: selectedDateKey,
          allowHolidayOverride: !cameraOnly && allowHolidayOverride,
        });
        setLastResult(result);
      } catch (err) {
        setLastResult({
          ok: false,
          code: 'STORAGE_ERROR',
          message: err instanceof Error ? err.message : 'Attendance could not be saved. Check your connection and try again.',
        });
      } finally {
        isSubmittingRef.current = false;
        setIsProcessing(false);
      }
    },
    [allowHolidayOverride, cameraOnly, onScanPayload, selectedDateKey]
  );

  const startCamera = async () => {
    setCameraError('');
    const version = ++cameraRequestVersion.current;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(cameraOnly ? 'Camera is unavailable. Open this page in a supported browser with camera access enabled.' : 'Camera API is unavailable on this browser. Use USB scanner, image upload, or manual input.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      if (cameraRequestVersion.current !== version || document.hidden) { stream.getTracks().forEach(track => track.stop()); return; }
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Camera permission denied';
      setCameraError(cameraOnly ? `Could not open camera: ${message}. Enable camera permissions and try again.` : `Could not open camera: ${message}. You can still use USB wedge, image upload, or manual entry.`);
      stopCamera();
    }
  };

  useEffect(() => {
    if (!cameraActive) return;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState >= video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: 'dontInvert',
          });
          if (decoded && decoded.data) {
            const now = Date.now();
            const sameAsRecent =
              decoded.data === lastDecodedRef.current.payload &&
              now - lastDecodedRef.current.at < SCAN_DEBOUNCE_MS;
            if (!sameAsRecent && !isSubmittingRef.current) {
              lastDecodedRef.current = { payload: decoded.data, at: now };
              void submitScan(decoded.data, 'qr_camera');
            }
          }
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
            {dayInfo.isWorking ? 'Working day' : dayInfo.reason}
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
                      <div className="w-[65%] max-w-52 aspect-square border-2 border-white/80 rounded-xl" />
                    </div>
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

            {isProcessing ? (
              <p className="text-xs text-[#536477] py-6 text-center">
                Verifying school-scoped token &amp; recording transaction...
              </p>
            ) : !lastResult ? (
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
                {lastResult.simulatedNotification && (
                  <p className="text-[11px] text-[#536477] pt-2 border-t border-[#E3E7EB]">
                    Simulated outbox: {lastResult.simulatedNotification.deliveryStatus} ·{' '}
                    {lastResult.simulatedNotification.maskedRecipient} (NOT CONNECTED)
                  </p>
                )}
              </div>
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
