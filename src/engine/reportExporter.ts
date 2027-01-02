import {
  CheckStatus,
  LinkGuardSettings,
  RiskAssessment,
  RiskLevel,
  RuntimeEvent,
} from '../types/linkguard';
import { HeatmapBucket } from './riskHistory';

export interface ExportAssessmentInput {
  assessment: RiskAssessment;
  settings: LinkGuardSettings;
  runtimeEvents?: RuntimeEvent[];
  heatmapData?: HeatmapBucket[];
}

export interface ScanReportPayload {
  reportMeta: {
    schemaVersion: '1.0';
    generator: 'LinkGuard Security Engine';
    exportedAt: string;
    sensitivity: LinkGuardSettings['sensitivity'];
    cautionThreshold: number;
    highRiskThreshold: number;
    builtInDetectorsEnabled: boolean;
    rdapLookupEnabled: boolean;
  };
  assessment: {
    url: string;
    rootDomain: string;
    decodedHostname: string;
    score: number;
    level: RiskLevel;
    label: string;
    overrideStatus: 'allowlisted' | 'blocklisted' | null;
    evaluatedAt: string;
    evaluatedAtMs: number;
  };
  domainInfo: RiskAssessment['domainInfo'];
  rdap: RiskAssessment['rdap'] | null;
  pageReport: RiskAssessment['pageReport'] | null;
  virusTotal: RiskAssessment['virusTotal'] | null;
  riskTelemetry: {
    totalSignals: number;
    highSeverityCount: number;
    warnSeverityCount: number;
    infoSeverityCount: number;
    scoreByLayer: {
      layer1UrlAndRdap: number;
      layer2FormsAndDom: number;
      layer3TrapsAndRuntime: number;
    };
    checksSummary: {
      pass: number;
      warn: number;
      fail: number;
      info: number;
      pending: number;
    };
    runtimeEventCount: number;
    recentRuntimeEvents: Array<{
      type: RuntimeEvent['type'];
      severity: RuntimeEvent['severity'];
      title: string;
      detail: string;
      scoreImpact: number;
      timestamp: string;
      evidence?: string;
    }>;
    heatmapSummary: {
      bucketCount: number;
      peakRisk: number;
      totalScanned: number;
      buckets: HeatmapBucket[];
    };
  };
  checks: Array<{
    id: string;
    layer: number;
    title: string;
    status: CheckStatus;
    summary: string;
    details: string[];
    highlights: string[];
  }>;
  signals: Array<{
    id: string;
    layer: number;
    category: string;
    severity: 'info' | 'warn' | 'high';
    scoreImpact: number;
    title: string;
    detail: string;
    evidence?: string;
    timestamp: string;
  }>;
}

const CHECK_STATUS_LABEL: Record<CheckStatus, string> = {
  pass: 'PASS',
  warn: 'WARN',
  fail: 'FAIL',
  info: 'INFO',
  pending: 'PENDING',
};

function safeSlug(raw: string): string {
  const cleaned = (raw || 'scan')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'scan';
}

function formatFilenameTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-${pad(
    date.getUTCHours()
  )}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

export function buildReportFilename(
  assessment: Pick<RiskAssessment, 'rootDomain'>,
  extension: 'json' | 'pdf',
  now = new Date()
): string {
  const slug = safeSlug(assessment.rootDomain);
  return `linkguard-report-${slug}-${formatFilenameTimestamp(now)}.${extension}`;
}

/**
 * Builds a structured, credential-free JSON report of the active scan assessment
 * and its defense-layer risk telemetry. Never includes API keys or session tokens.
 */
export function buildScanReportPayload(input: ExportAssessmentInput): ScanReportPayload {
  const { assessment, settings, runtimeEvents = [], heatmapData = [] } = input;
  const sortedSignals = [...assessment.signals].sort((a, b) => b.scoreImpact - a.scoreImpact);

  let highSeverityCount = 0;
  let warnSeverityCount = 0;
  let infoSeverityCount = 0;
  let layer1 = 0;
  let layer2 = 0;
  let layer3 = 0;

  for (const sig of sortedSignals) {
    if (sig.severity === 'high') highSeverityCount += 1;
    else if (sig.severity === 'warn') warnSeverityCount += 1;
    else infoSeverityCount += 1;

    if (sig.layer === 1) layer1 += Math.max(0, sig.scoreImpact);
    else if (sig.layer === 2) layer2 += Math.max(0, sig.scoreImpact);
    else layer3 += Math.max(0, sig.scoreImpact);
  }

  const checksSummary = { pass: 0, warn: 0, fail: 0, info: 0, pending: 0 };
  for (const c of assessment.checks) {
    checksSummary[c.status] += 1;
  }

  const recentRuntimeEvents = runtimeEvents.slice(0, 25).map((ev) => ({
    type: ev.type,
    severity: ev.severity,
    title: ev.title,
    detail: ev.detail,
    scoreImpact: ev.scoreImpact ?? 0,
    timestamp: new Date(ev.timestamp).toISOString(),
    ...(ev.evidence ? { evidence: ev.evidence } : {}),
  }));

  let peakRisk = 0;
  let totalScanned = 0;
  for (const b of heatmapData) {
    if (b.peakScore > peakRisk) peakRisk = b.peakScore;
    totalScanned += b.scans;
  }

  return {
    reportMeta: {
      schemaVersion: '1.0',
      generator: 'LinkGuard Security Engine',
      exportedAt: new Date().toISOString(),
      sensitivity: settings.sensitivity,
      cautionThreshold: settings.cautionThreshold ?? 30,
      highRiskThreshold: settings.highRiskThreshold ?? 70,
      builtInDetectorsEnabled: settings.useBuiltInDetectors !== false,
      rdapLookupEnabled: Boolean(settings.rdapLookupEnabled),
    },
    assessment: {
      url: assessment.url,
      rootDomain: assessment.rootDomain,
      decodedHostname: assessment.domainInfo.decodedHostname,
      score: assessment.score,
      level: assessment.level,
      label: assessment.label,
      overrideStatus: assessment.overrideStatus ?? null,
      evaluatedAt: new Date(assessment.evaluatedAt).toISOString(),
      evaluatedAtMs: assessment.evaluatedAt,
    },
    domainInfo: assessment.domainInfo,
    rdap: assessment.rdap ?? null,
    pageReport: assessment.pageReport ?? null,
    virusTotal: assessment.virusTotal ?? null,
    riskTelemetry: {
      totalSignals: sortedSignals.length,
      highSeverityCount,
      warnSeverityCount,
      infoSeverityCount,
      scoreByLayer: {
        layer1UrlAndRdap: layer1,
        layer2FormsAndDom: layer2,
        layer3TrapsAndRuntime: layer3,
      },
      checksSummary,
      runtimeEventCount: runtimeEvents.length,
      recentRuntimeEvents,
      heatmapSummary: {
        bucketCount: heatmapData.length,
        peakRisk,
        totalScanned,
        buckets: heatmapData.slice(-24),
      },
    },
    checks: assessment.checks.map((c) => ({
      id: c.id,
      layer: c.layer,
      title: c.title,
      status: c.status,
      summary: c.summary,
      details: [...c.details],
      highlights: [...(c.highlights ?? [])],
    })),
    signals: sortedSignals.map((s) => ({
      id: s.id,
      layer: s.layer,
      category: s.category,
      severity: s.severity,
      scoreImpact: s.scoreImpact,
      title: s.title,
      detail: s.detail,
      ...(s.evidence ? { evidence: s.evidence } : {}),
      timestamp: new Date(s.timestamp).toISOString(),
    })),
  };
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(href), 1500);
}

/** Standard PDF Helvetica only covers WinAnsi/Latin-1 cleanly; replace unsupported glyphs safely. */
function pdfSafeText(value: unknown, maxLen = 500): string {
  const str = String(value ?? '')
    .replace(/\u2014|\u2013/g, '-')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201c|\u201d/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u00b7/g, '|')
    .replace(/\u2192/g, '->')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, (ch) => {
      const cp = ch.codePointAt(0);
      return cp !== undefined ? `[U+${cp.toString(16).toUpperCase()}]` : '?';
    });
  return str.length > maxLen ? `${str.slice(0, maxLen - 3)}...` : str;
}

export function exportAssessmentAsJson(input: ExportAssessmentInput): string {
  const payload = buildScanReportPayload(input);
  const filename = buildReportFilename(input.assessment, 'json');
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  triggerBrowserDownload(blob, filename);
  return filename;
}

function riskColors(level: RiskLevel): {
  primary: [number, number, number];
  softBg: [number, number, number];
  text: [number, number, number];
  badgeText: string;
} {
  if (level === 'high') {
    return {
      primary: [225, 29, 72],
      softBg: [255, 241, 242],
      text: [136, 19, 55],
      badgeText: 'HIGH RISK',
    };
  }
  if (level === 'caution') {
    return {
      primary: [217, 119, 6],
      softBg: [255, 251, 235],
      text: [120, 53, 15],
      badgeText: 'CAUTION',
    };
  }
  return {
    primary: [16, 185, 129],
    softBg: [236, 253, 245],
    text: [6, 78, 59],
    badgeText: 'SAFE',
  };
}

function statusChipColors(status: CheckStatus): {
  bg: [number, number, number];
  fg: [number, number, number];
} {
  switch (status) {
    case 'fail':
      return { bg: [225, 29, 72], fg: [255, 255, 255] };
    case 'warn':
      return { bg: [245, 158, 11], fg: [15, 23, 42] };
    case 'pass':
      return { bg: [16, 185, 129], fg: [15, 23, 42] };
    default:
      return { bg: [203, 213, 225], fg: [30, 41, 59] };
  }
}

export async function exportAssessmentAsPdf(input: ExportAssessmentInput): Promise<string> {
  const { jsPDF } = await import('jspdf');
  const payload = buildScanReportPayload(input);
  const filename = buildReportFilename(input.assessment, 'pdf');
  const palette = riskColors(payload.assessment.level);

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;
  const bottomLimit = pageHeight - 48;

  let y = 0;

  const ensureSpace = (needed: number) => {
    if (y + needed > bottomLimit) {
      doc.addPage();
      y = margin;
    }
  };

  const drawSectionTitle = (title: string) => {
    ensureSpace(28);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(title.toUpperCase(), margin, y);
    y += 5;
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(1.2);
    doc.line(margin, y, margin + contentWidth, y);
    y += 12;
  };

  // Top Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 74, 'F');
  doc.setFillColor(...palette.primary);
  doc.rect(0, 74, pageWidth, 4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(255, 255, 255);
  doc.text('LINKGUARD', margin, 34);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(203, 213, 225);
  doc.text('Scan Assessment & Risk Telemetry Report', margin, 51);

  doc.setFont('courier', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Exported: ${payload.reportMeta.exportedAt.replace('T', ' ').slice(0, 19)} UTC`,
    pageWidth - margin,
    33,
    { align: 'right' }
  );
  doc.text(
    `Policy: ${payload.reportMeta.sensitivity.toUpperCase()} (${payload.reportMeta.cautionThreshold}+ / ${payload.reportMeta.highRiskThreshold}+)`,
    pageWidth - margin,
    49,
    { align: 'right' }
  );

  y = 98;

  // Risk Score Hero Card
  const targetUrlLines = doc.splitTextToSize(pdfSafeText(payload.assessment.url, 300), contentWidth - 155);
  const heroHeight = Math.max(84, 58 + targetUrlLines.length * 12);
  doc.setFillColor(...palette.softBg);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(1.2);
  doc.rect(margin, y, contentWidth, heroHeight, 'FD');

  // Score Box
  doc.setFillColor(...palette.primary);
  doc.rect(margin + 12, y + 12, 96, heroHeight - 24, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(30);
  doc.setTextColor(payload.assessment.level === 'caution' ? 15 : 255, payload.assessment.level === 'caution' ? 23 : 255, payload.assessment.level === 'caution' ? 42 : 255);
  doc.text(String(payload.assessment.score), margin + 60, y + heroHeight / 2 + 2, { align: 'center' });
  doc.setFontSize(8);
  doc.text('/ 100 RISK', margin + 60, y + heroHeight / 2 + 16, { align: 'center' });

  // Target Details inside Hero
  const heroTextX = margin + 122;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...palette.text);
  doc.text(pdfSafeText(payload.assessment.rootDomain), heroTextX, y + 26);

  // Badge chip
  const chipLabel = payload.assessment.overrideStatus
    ? `${palette.badgeText} | ${payload.assessment.overrideStatus.toUpperCase()}`
    : palette.badgeText;
  doc.setFont('courier', 'bold');
  doc.setFontSize(7.5);
  const chipW = doc.getTextWidth(chipLabel) + 12;
  doc.setFillColor(...palette.primary);
  doc.rect(margin + contentWidth - chipW - 12, y + 14, chipW, 16, 'F');
  doc.setTextColor(payload.assessment.level === 'caution' ? 15 : 255, payload.assessment.level === 'caution' ? 23 : 255, payload.assessment.level === 'caution' ? 42 : 255);
  doc.text(chipLabel, margin + contentWidth - chipW / 2 - 12, y + 25, { align: 'center' });

  doc.setFont('courier', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(targetUrlLines, heroTextX, y + 43);

  const barY = y + heroHeight - 20;
  const barW = contentWidth - 134;
  doc.setFillColor(226, 232, 240);
  doc.rect(heroTextX, barY, barW, 6, 'F');
  doc.setFillColor(...palette.primary);
  doc.rect(heroTextX, barY, Math.max(4, (barW * Math.min(100, Math.max(0, payload.assessment.score))) / 100), 6, 'F');

  y += heroHeight + 22;

  // Domain & Risk Telemetry Grid
  drawSectionTitle('Domain & Threat Telemetry');
  const rdapText =
    payload.rdap?.status === 'ok' && typeof payload.rdap.ageDays === 'number'
      ? `${payload.rdap.ageDays}d old${payload.rdap.registrar ? ` (${payload.rdap.registrar})` : ''}`
      : payload.rdap?.status === 'skipped'
      ? 'Disabled in Settings'
      : 'Unavailable';
  const vtText = payload.virusTotal
    ? payload.virusTotal.error
      ? `Error: ${payload.virusTotal.error}`
      : `${payload.virusTotal.malicious} malicious | ${payload.virusTotal.suspicious} suspicious | ${payload.virusTotal.harmless} clean`
    : 'Not run';
  const formText = payload.pageReport
    ? `${payload.pageReport.passwordFieldCount} pwd | ${payload.pageReport.otpFieldCount} OTP | ${payload.pageReport.cardFieldCount} card | ${payload.pageReport.crossDomainForms.length} x-domain`
    : 'No DOM report';

  const kvRows: Array<[string, string]> = [
    ['Decoded Hostname', pdfSafeText(payload.domainInfo.decodedHostname, 72)],
    ['Protocol / TLD', `${payload.domainInfo.protocol} | .${payload.domainInfo.tld || 'n/a'}`],
    ['Punycode / @ Trick', `${payload.domainInfo.isPunycode ? 'YES' : 'No'} | ${payload.domainInfo.hasUserinfoAt ? 'YES' : 'No'}`],
    ['Brand Match', payload.domainInfo.matchedBrand ? `${payload.domainInfo.matchedBrand} (${payload.domainInfo.brandMatchType ?? 'match'})` : 'None'],
    ['RDAP Domain Age', pdfSafeText(rdapText, 56)],
    ['VirusTotal Scan', pdfSafeText(vtText, 64)],
    ['Form & Input Scan', pdfSafeText(formText, 64)],
    [
      'Signals Summary',
      `${payload.riskTelemetry.totalSignals} total (${payload.riskTelemetry.highSeverityCount} high | ${payload.riskTelemetry.warnSeverityCount} warn | ${payload.riskTelemetry.infoSeverityCount} info)`,
    ],
  ];

  const colW = (contentWidth - 10) / 2;
  for (let i = 0; i < kvRows.length; i += 2) {
    ensureSpace(34);
    for (let c = 0; c < 2; c++) {
      const item = kvRows[i + c];
      if (!item) continue;
      const x = margin + c * (colW + 10);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.7);
      doc.rect(x, y, colW, 30, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(item[0].toUpperCase(), x + 8, y + 11);
      doc.setFont('courier', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(15, 23, 42);
      doc.text(pdfSafeText(item[1], 48), x + 8, y + 23);
    }
    y += 35;
  }

  y += 10;

  // Score by Defense Layer
  drawSectionTitle('Risk Score Breakdown by Defense Layer');
  const layerRows = [
    {
      label: 'Layer 1 - URL, Brand & RDAP',
      value: payload.riskTelemetry.scoreByLayer.layer1UrlAndRdap,
      color: [14, 165, 233] as [number, number, number],
    },
    {
      label: 'Layer 2 - Forms, DOM & Clickjack',
      value: payload.riskTelemetry.scoreByLayer.layer2FormsAndDom,
      color: [99, 102, 241] as [number, number, number],
    },
    {
      label: 'Layer 3 - Traps, Downloads & Runtime',
      value: payload.riskTelemetry.scoreByLayer.layer3TrapsAndRuntime,
      color: [225, 29, 72] as [number, number, number],
    },
  ];
  const maxLayer = Math.max(100, ...layerRows.map((r) => r.value));
  for (const row of layerRows) {
    ensureSpace(24);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text(row.label, margin, y + 9);
    doc.setFont('courier', 'bold');
    doc.text(`+${row.value} pts`, margin + contentWidth, y + 9, { align: 'right' });
    const trackX = margin + 175;
    const trackW = contentWidth - 230;
    doc.setFillColor(226, 232, 240);
    doc.rect(trackX, y + 2, trackW, 7, 'F');
    if (row.value > 0) {
      doc.setFillColor(...row.color);
      doc.rect(trackX, y + 2, Math.max(4, (trackW * Math.min(maxLayer, row.value)) / maxLayer), 7, 'F');
    }
    y += 19;
  }

  y += 10;

  // Defense Checks
  drawSectionTitle('Defense Layer Checks');
  for (const check of payload.checks) {
    const summaryLines = doc.splitTextToSize(pdfSafeText(check.summary, 200), contentWidth - 96);
    const detailLines = check.details
      .slice(0, 2)
      .flatMap((d) => doc.splitTextToSize(`- ${pdfSafeText(d, 200)}`, contentWidth - 96));
    const cardH = 16 + summaryLines.length * 10 + detailLines.length * 9 + 6;
    ensureSpace(cardH + 6);

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.7);
    doc.rect(margin, y, contentWidth, cardH, 'FD');

    const chip = statusChipColors(check.status);
    doc.setFillColor(...chip.bg);
    doc.rect(margin + 8, y + 9, 48, 15, 'F');
    doc.setFont('courier', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...chip.fg);
    doc.text(CHECK_STATUS_LABEL[check.status], margin + 32, y + 19, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafeText(`L${check.layer} | ${check.title}`), margin + 68, y + 16);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(51, 65, 85);
    doc.text(summaryLines, margin + 68, y + 27);

    if (detailLines.length > 0) {
      doc.setFont('courier', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(100, 116, 139);
      doc.text(detailLines, margin + 68, y + 27 + summaryLines.length * 10 + 2);
    }

    y += cardH + 6;
  }

  y += 10;

  // Risk Signals
  drawSectionTitle(`Triggered Risk Signals (${payload.signals.length})`);
  if (payload.signals.length === 0) {
    ensureSpace(26);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text('No risk signals triggered for this URL under the active rule policy.', margin, y + 10);
    y += 24;
  } else {
    for (const sig of payload.signals.slice(0, 30)) {
      const detailLines = doc.splitTextToSize(pdfSafeText(sig.detail, 260), contentWidth - 76);
      const evidenceLines = sig.evidence
        ? doc.splitTextToSize(`Evidence: ${pdfSafeText(sig.evidence, 180)}`, contentWidth - 76)
        : [];
      const rowH = 18 + detailLines.length * 10 + evidenceLines.length * 9 + 6;
      ensureSpace(rowH + 5);

      const stripeColor: [number, number, number] =
        sig.severity === 'high'
          ? [225, 29, 72]
          : sig.severity === 'warn'
          ? [245, 158, 11]
          : [100, 116, 139];

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, contentWidth, rowH, 'FD');
      doc.setFillColor(...stripeColor);
      doc.rect(margin, y, 4, rowH, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(15, 23, 42);
      doc.text(pdfSafeText(sig.title, 90), margin + 12, y + 13);

      doc.setFont('courier', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...stripeColor);
      doc.text(
        `${sig.severity.toUpperCase()} | +${sig.scoreImpact}`,
        margin + contentWidth - 10,
        y + 13,
        { align: 'right' }
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(51, 65, 85);
      doc.text(detailLines, margin + 12, y + 25);

      if (evidenceLines.length > 0) {
        doc.setFont('courier', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(100, 116, 139);
        doc.text(evidenceLines, margin + 12, y + 25 + detailLines.length * 10 + 1);
      }
      y += rowH + 5;
    }
  }

  // Recent Runtime Events (if any)
  if (payload.riskTelemetry.recentRuntimeEvents.length > 0) {
    y += 10;
    drawSectionTitle(`Runtime Telemetry Events (${payload.riskTelemetry.runtimeEventCount})`);
    for (const ev of payload.riskTelemetry.recentRuntimeEvents.slice(0, 12)) {
      const line = `${ev.timestamp.slice(11, 19)} UTC  [${ev.severity.toUpperCase()}]  ${ev.title} - ${ev.detail}`;
      const wrapped = doc.splitTextToSize(pdfSafeText(line, 220), contentWidth - 12);
      ensureSpace(wrapped.length * 10 + 8);
      doc.setFont('courier', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(51, 65, 85);
      doc.text(wrapped, margin + 6, y + 8);
      y += wrapped.length * 10 + 4;
    }
  }

  // Page Footers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.6);
    doc.line(margin, pageHeight - 30, margin + contentWidth, pageHeight - 30);
    doc.setFont('courier', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Generated locally by LinkGuard. API keys, tokens, and credentials are excluded.',
      margin,
      pageHeight - 17
    );
    doc.text(`Page ${p} of ${totalPages}`, margin + contentWidth, pageHeight - 17, {
      align: 'right',
    });
  }

  doc.save(filename);
  return filename;
}
