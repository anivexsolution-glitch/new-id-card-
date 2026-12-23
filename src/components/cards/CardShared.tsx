import { CardCustomization, SchoolSettings, Student, TemplateId } from '../../types';
import { CardCanvas, TextBlock, Logo, Signature, getPalette } from './CardDesignSystem';
import { BackAttendanceQR } from './BackAttendanceQR';
import { hasValidStudentPhoto } from '../../utils/photoUtils';

export interface CardRenderProps {
  student: Student;
  schoolSettings: SchoolSettings;
  showLogo?: boolean;
  showSignature?: boolean;
  showBarcode?: boolean;
  visibleFields: SchoolSettings['visibleFields'];
  primaryColorOverride?: string;
  accentColorOverride?: string;
  customization?: Partial<CardCustomization>;
  id?: string;
  className?: string;
}

// HTML equivalents used by the student verification screen.
export const StudentPhoto: React.FC<{ student: Student; className?: string; borderClass?: string }> = ({ student, className = 'w-16 h-20', borderClass = 'border border-slate-200' }) => {
  const crop = student.photoCrop || { zoom: 1, x: 0, y: 0 };
  return <div className={`relative overflow-hidden bg-slate-100 flex items-center justify-center shrink-0 ${borderClass} ${className}`}>
    {hasValidStudentPhoto(student.photoUrl) ? <img src={student.photoUrl} alt={student.name} className="w-full h-full object-cover" style={{ transform: `scale(${crop.zoom || 1}) translate(${crop.x || 0}%, ${crop.y || 0}%)` }} /> : <span className="text-xs text-slate-400">Photo</span>}
  </div>;
};
export const SchoolLogo: React.FC<{ schoolSettings: SchoolSettings; className?: string }> = ({ schoolSettings, className = 'w-9 h-9' }) => <div className={`shrink-0 bg-white flex items-center justify-center ${className}`}>
  {schoolSettings.logoUrl ? <img src={schoolSettings.logoUrl} alt={schoolSettings.schoolName} className="max-w-full max-h-full object-contain" /> : <span className="font-serif text-sm">SCH</span>}
</div>;

export const CardBackSide: React.FC<CardRenderProps & { orientation: 'portrait' | 'landscape'; templateId: TemplateId }> = ({ student, schoolSettings, orientation, templateId, visibleFields, showLogo = true, showSignature = true, customization, id, className }) => {
  const p = getPalette(templateId, schoolSettings);
  const cust = customization;
  const ink = cust?.primaryColorOverride || p.ink;
  const accent = cust?.accentColorOverride || p.accent;
  const paper = cust?.surfaceColorOverride || p.paper;
  const textInk = cust?.textColorOverride || p.textInk;
  const muted = cust?.labelColorOverride || p.muted;
  const logoShape = cust?.logoShape || 'circle';
  const logoBadgeStyle = cust?.logoBadgeStyle || 'white';
  const cardNo = student.idCardNumber || student.id;

  const portrait = orientation === 'portrait';
  const w = portrait ? 540 : 856;
  const h = portrait ? 856 : 540;
  const inset = 36;
  const content = w - inset * 2;
  const backLogoSize = Math.min(Math.max(cust?.logoSize ? Math.round(cust.logoSize * 0.85) : (portrait ? 78 : 68), 64), 82);
  const titleOffset = showLogo ? backLogoSize + 16 : 0;
  const instructions = [
    'Carry this card during school hours and school transport.',
    'This card is non-transferable and remains school property.',
    'Report a lost card to the school office.',
    'If found, please return this card to the school.'
  ];

  // Physical CR80 scale: 10 SVG units = 1 mm -> 250 units = 25.0 mm x 25.0 mm
  const qrSize = 250;
  const qrX = portrait ? (w - qrSize) / 2 : w - inset - qrSize;
  const qrY = portrait ? 308 : 144;

  const headerSubtitleY = portrait ? 114 : 99;
  const headerLineY = portrait ? 138 : 122;
  const bodyY = portrait ? 154 : 144;
  const bodyStep = portrait ? 36 : 38;
  const bodyW = portrait ? content : 506;

  return (
    <CardCanvas
      orientation={orientation}
      id={id}
      className={className}
      label={`${schoolSettings.schoolName} — ${student.name}, reverse`}
      surfaceColor={paper}
      watermarkUrl={schoolSettings.logoUrl}
      watermarkEnabled={cust?.watermarkEnabled ?? true}
      watermarkOpacity={cust?.watermarkOpacity ?? 0.08}
      watermarkSize={cust?.watermarkSize ?? 280}
      bodyFont={cust?.fontFamily}
      headingFont={cust?.headingFontFamily}
    >
      <rect width={w} height={10} fill={ink} />
      {showLogo && <Logo schoolSettings={schoolSettings} x={inset} y={portrait ? 24 : 20} size={backLogoSize} shape={logoShape} badgeStyle={logoBadgeStyle} ringColor={accent} />}
      <TextBlock text={schoolSettings.schoolName} x={inset + titleOffset} y={portrait ? 30 : 25} width={content - titleOffset} fontSize={cust?.schoolNameFontSize ? Math.min(cust.schoolNameFontSize, 32) : (portrait ? 29 : 30)} lineHeight={1.08} weight={700} role="heading" fill={textInk} maxLines={2} />
      <TextBlock text="CARDHOLDER INFORMATION" x={inset} y={headerSubtitleY} width={content} fontSize={13.5} weight={700} letterSpacing={2.2} fill={muted} maxLines={1} />
      <line x1={inset} x2={w - inset} y1={headerLineY} y2={headerLineY} stroke={accent} strokeWidth={2} />

      {instructions.map((instruction, index) => (
        <g key={instruction}>
          <TextBlock text={`0${index + 1}`} x={inset} y={bodyY + index * bodyStep} width={30} fontSize={14} fill={textInk} weight={700} />
          <TextBlock text={instruction} x={inset + 34} y={bodyY + index * bodyStep} width={bodyW - 34} fontSize={portrait ? 15 : 15.5} lineHeight={1.15} weight={500} maxLines={2} fill="#2d3733" />
        </g>
      ))}

      {/* Mandatory standards-compliant Attendance QR — rendered unconditionally on every card back */}
      <BackAttendanceQR student={student} x={qrX} y={qrY} size={qrSize} showCaption />

      {portrait ? (
        <>
          <line x1={inset} x2={w - inset} y1={590} y2={590} stroke="#ccd3cb" />
          <TextBlock text="SCHOOL OFFICE" x={inset} y={604} width={276} fontSize={12} fill={textInk} weight={700} letterSpacing={1.2} />
          {visibleFields.schoolContact !== false && <TextBlock text={schoolSettings.contactNumber} x={inset} y={622} width={276} fontSize={19} weight={700} maxLines={1} fill={textInk} />}
          {visibleFields.schoolAddress !== false && <TextBlock text={schoolSettings.address} x={inset} y={648} width={276} fontSize={14.5} lineHeight={1.16} weight={500} maxLines={3} fill="#3d4943" />}
          {visibleFields.contactNumber !== false && (
            <>
              <TextBlock text="EMERGENCY CONTACT" x={330} y={604} width={174} fontSize={11.5} weight={700} letterSpacing={1.0} fill={muted} maxLines={1} />
              <TextBlock text={student.emergencyContact || student.contactNumber} x={330} y={622} width={174} fontSize={18.5} weight={700} fill={textInk} maxLines={1} />
            </>
          )}
          <line x1={inset} x2={w - inset} y1={718} y2={718} stroke="#ccd3cb" />
          <TextBlock text="STUDENT ID" x={inset} y={736} width={280} fontSize={12.5} fill="#475569" weight={700} letterSpacing={0.8} maxLines={1} />
          <TextBlock text={cardNo} x={inset} y={755} width={280} fontSize={19.5} fill="#0f172a" weight={800} maxLines={2} />
          {showSignature && (
            <Signature
              schoolSettings={schoolSettings}
              x={w - inset - Math.min(cust?.signatureWidth || 144, 168)}
              y={732}
              width={Math.min(cust?.signatureWidth || 144, 168)}
              height={Math.min(cust?.signatureHeight || 62, 66)}
              title={cust?.signatureTitle || 'PRINCIPAL'}
              fill={ink}
            />
          )}
        </>
      ) : (
        <>
          <line x1={inset} x2={inset + bodyW} y1={296} y2={296} stroke="#ccd3cb" />
          <TextBlock text="SCHOOL OFFICE" x={inset} y={310} width={292} fontSize={12} fill={textInk} weight={700} letterSpacing={1.2} />
          {visibleFields.schoolContact !== false && <TextBlock text={schoolSettings.contactNumber} x={inset} y={328} width={292} fontSize={19} weight={700} maxLines={1} fill={textInk} />}
          {visibleFields.schoolAddress !== false && <TextBlock text={schoolSettings.address} x={inset} y={354} width={292} fontSize={14} lineHeight={1.15} weight={500} maxLines={2} fill="#3d4943" />}
          {visibleFields.contactNumber !== false && (
            <>
              <TextBlock text="EMERGENCY CONTACT" x={344} y={310} width={198} fontSize={11.5} weight={700} letterSpacing={1.0} fill={muted} maxLines={1} />
              <TextBlock text={student.emergencyContact || student.contactNumber} x={344} y={328} width={198} fontSize={19} weight={700} fill={textInk} maxLines={1} />
            </>
          )}
          <line x1={inset} x2={inset + bodyW} y1={412} y2={412} stroke="#ccd3cb" />
          <TextBlock text="STUDENT ID" x={inset} y={428} width={bodyW} fontSize={12.5} fill="#475569" weight={700} letterSpacing={0.8} maxLines={1} />
          <TextBlock text={cardNo} x={inset} y={447} width={bodyW} fontSize={20} fill="#0f172a" weight={800} maxLines={1} />
          {showSignature && (
            <Signature
              schoolSettings={schoolSettings}
              x={w - inset - Math.min(cust?.signatureWidth || 144, 180)}
              y={426}
              width={Math.min(cust?.signatureWidth || 144, 180)}
              height={Math.min(cust?.signatureHeight || 62, 64)}
              title={cust?.signatureTitle || 'PRINCIPAL'}
              fill={ink}
            />
          )}
        </>
      )}

      <rect x={0} y={h - 34} width={w} height={34} fill={ink} />
      <TextBlock text={visibleFields.session !== false ? `ACADEMIC SESSION  ${schoolSettings.academicSession || student.session}` : 'STUDENT IDENTITY CARD'} x={inset} y={h - 24} width={content} fontSize={14} weight={700} fill={p.onInk} letterSpacing={1.4} maxLines={1} />
    </CardCanvas>
  );
};


