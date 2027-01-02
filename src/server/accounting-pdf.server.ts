import { MURIVEST_LOGO_JPEG_BASE64 } from "./murivest-logo.server";

export type ReportSection = {
  title?: string;
  columns: string[];
  rows: (string | number | null | undefined)[][];
  widths?: number[];
};

export type CompanyLetterhead = {
  legalName?: string;
  tradingName?: string;
  entityType?: string;
  kraPin?: string;
  brsRegistrationNumber?: string;
  vatRegistrationNumber?: string;
  registeredAddress?: string;
  physicalAddress?: string;
  phone?: string;
  email?: string;
  website?: string;
  reportRef?: string;
  preparedBy?: string;
  periodLabel?: string;
  dataSource?: string;
  confidentiality?: string;
};

export type ReportDocument = {
  title: string;
  subtitle?: string;
  generatedAt?: string;
  companies?: CompanyLetterhead;
  company?: CompanyLetterhead;
  complianceNotes?: string;
  sections: ReportSection[];
};

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 34;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const HEADER_HEIGHT = 58;
const CONTENT_TOP = PAGE_HEIGHT - MARGIN - HEADER_HEIGHT - 14;
const LOGO_WIDTH = 44;
const LOGO_HEIGHT = 40.4;

function ascii(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u00b7/g, "-")
    .replace(/\u2022/g, "-")
    .replace(/[^\x20-\x7e]/g, "");
}

function pdfEscape(text: string): string {
  return ascii(text).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrapText(text: string, width: number, fontSize: number): string[] {
  const maxChars = Math.max(4, Math.floor(width / (fontSize * 0.5)));
  const words = ascii(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isFinite(value)
      ? value.toLocaleString("en-US", { maximumFractionDigits: 2 })
      : "";
  }
  return String(value);
}

function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

const enc = new TextEncoder();

export function buildReportPdf(doc: ReportDocument): Uint8Array {
  const company = doc.company ?? doc.companies ?? {};
  const legalName = company.legalName || "Murivest Group Ltd";
  const entityLabel =
    company.entityType === "real_estate_company"
      ? "Real Estate & Property Services Company"
      : company.entityType === "company"
        ? "Limited Liability Company"
        : company.entityType || "Company";
  const regulatorLine = `KRA PIN: ${company.kraPin || "Registration pending"}  |  BRS Reg No: ${company.brsRegistrationNumber || "Registration pending"}  |  VAT Reg: ${company.vatRegistrationNumber || "Registration pending"}`;
  const contactParts = [
    company.registeredAddress || company.physicalAddress || "Nairobi, Kenya",
    company.phone ? `Tel: ${company.phone}` : "",
    company.email ? `Email: ${company.email}` : "",
    company.website || "murivest.com",
  ].filter(Boolean);
  const contactLine = contactParts.join("  |  ");

  type Page = string[];
  const pages: Page[] = [];
  let page: Page = [];
  let y = CONTENT_TOP;
  const newPage = () => {
    if (page.length) pages.push(page);
    page = [];
    y = CONTENT_TOP;
  };
  const ensure = (needed: number) => {
    if (y - needed < MARGIN + 26) newPage();
  };
  const text = (value: string, x: number, size: number, bold = false) => {
    page.push(`BT /${bold ? "F2" : "F1"} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${pdfEscape(value)}) Tj ET`);
  };
  const rule = () => {
    page.push(`0.9 w ${MARGIN.toFixed(2)} ${y.toFixed(2)} m ${(PAGE_WIDTH - MARGIN).toFixed(2)} ${y.toFixed(2)} l S`);
  };

  // Report heading (below the letterhead)
  text(doc.title, MARGIN, 15, true);
  y -= 17;
  if (doc.subtitle) {
    text(doc.subtitle, MARGIN, 8.5);
    y -= 12;
  }
  const metaParts = [
    `Generated ${doc.generatedAt ?? new Date().toISOString()}`,
    company.reportRef ? `Ref ${company.reportRef}` : "",
    company.preparedBy ? `Prepared by ${company.preparedBy}` : "",
    "Currency: KES unless stated",
  ].filter(Boolean);
  text(metaParts.join("  |  "), MARGIN, 7.5);
  y -= 12;
  if (company.dataSource) {
    text(`Source: ${company.dataSource}`, MARGIN, 7.5);
    y -= 12;
  }
  rule();
  y -= 14;

  for (const section of doc.sections) {
    if (y < MARGIN + 70) newPage();
    if (section.title) {
      ensure(32);
      text(section.title, MARGIN, 10.5, true);
      y -= 14;
    }
    const columns = section.columns;
    const colCount = Math.max(1, columns.length);
    const totalWidth = section.widths?.reduce((a, b) => a + b, 0) || colCount;
    const widths = columns.map((_, index) => {
      const raw = section.widths?.[index] ?? 1;
      return (raw / totalWidth) * CONTENT_WIDTH;
    });

    const drawRow = (cells: unknown[], bold: boolean) => {
      const font = 8;
      const wrapped = columns.map((_, index) =>
        wrapText(formatCell(cells[index]), widths[index]! - 8, font),
      );
      const rowHeight = Math.max(12, ...wrapped.map((w) => w.length * 10 + 4));
      ensure(rowHeight);
      let x = MARGIN;
      for (let index = 0; index < columns.length; index += 1) {
        const lines = wrapped[index]!;
        let localY = y;
        for (const rowLine of lines) {
          page.push(`BT /${bold ? "F2" : "F1"} ${font} Tf 1 0 0 1 ${(x + 2).toFixed(2)} ${(localY - 9).toFixed(2)} Tm (${pdfEscape(rowLine)}) Tj ET`);
          localY -= 10;
        }
        x += widths[index]!;
      }
      y -= rowHeight;
    };

    if (columns.length) {
      const headerHeight = 16;
      ensure(headerHeight + 14);
      page.push("0.94 g");
      page.push(`${MARGIN} ${(y - headerHeight).toFixed(2)} ${CONTENT_WIDTH.toFixed(2)} ${headerHeight} re f`);
      page.push("0 g");
      drawRow(columns, true);
      rule();
      for (const row of section.rows) drawRow(row, false);
    }
    y -= 12;
  }

  if (doc.complianceNotes) {
    ensure(40);
    const notes = wrapText(`Compliance statement: ${doc.complianceNotes}`, CONTENT_WIDTH, 7.5);
    for (const line of notes) {
      ensure(11);
      page.push(`BT /F1 7.5 Tf 1 0 0 1 ${MARGIN.toFixed(2)} ${(y - 9).toFixed(2)} Tm (${pdfEscape(line)}) Tj ET`);
      y -= 10;
    }
  }

  if (page.length) pages.push(page);
  if (pages.length === 0) pages.push(["BT /F1 10 Tf 1 0 0 1 40 760 Tm (No data) Tj ET"]);

  const headerCommands = () => {
    const top = PAGE_HEIGHT - MARGIN;
    const parts: string[] = [];
    const imgY = top - LOGO_HEIGHT;
    parts.push(`q ${LOGO_WIDTH} 0 0 ${LOGO_HEIGHT} ${MARGIN} ${imgY.toFixed(2)} cm /Im1 Do Q`);
    const tx = MARGIN + LOGO_WIDTH + 10;
    const lineText = (value: string, lineY: number, size: number, bold = false) =>
      parts.push(
        `BT /${bold ? "F2" : "F1"} ${size} Tf 1 0 0 1 ${tx.toFixed(2)} ${lineY.toFixed(2)} Tm (${pdfEscape(value)}) Tj ET`,
      );
    lineText(legalName, top - 11, 13, true);
    lineText(`${entityLabel}${company.tradingName && company.tradingName !== legalName ? ` | Trading as ${company.tradingName}` : ""}`, top - 23, 7.5);
    lineText(regulatorLine, top - 34, 7.2);
    lineText(contactLine, top - 45, 7.2);
    // Right-hand document control block
    const rightX = PAGE_WIDTH - MARGIN - 135;
    const rightText = (value: string, lineY: number, size: number, bold = false) =>
      parts.push(
        `BT /${bold ? "F2" : "F1"} ${size} Tf 1 0 0 1 ${rightX.toFixed(2)} ${lineY.toFixed(2)} Tm (${pdfEscape(value)}) Tj ET`,
      );
    rightText((company.confidentiality || "CONFIDENTIAL").toUpperCase(), top - 11, 8, true);
    if (company.reportRef) rightText(`Ref: ${company.reportRef}`, top - 23, 7.2);
    if (company.periodLabel) rightText(company.periodLabel.slice(0, 42), top - 34, 7.2);
    parts.push(`0.8 w ${MARGIN.toFixed(2)} ${(top - HEADER_HEIGHT + 4).toFixed(2)} m ${(PAGE_WIDTH - MARGIN).toFixed(2)} ${(top - HEADER_HEIGHT + 4).toFixed(2)} l S`);
    return parts.join("\n");
  };

  const footerCommands = (pageIndex: number, total: number) => {
    const footY = MARGIN - 15;
    const left = `${legalName} | KRA PIN: ${company.kraPin || "Registration pending"} | BRS: ${company.brsRegistrationNumber || "Registration pending"} | Confidential`;
    return [
      `0.5 w ${MARGIN.toFixed(2)} ${(MARGIN - 5).toFixed(2)} m ${(PAGE_WIDTH - MARGIN).toFixed(2)} ${(MARGIN - 5).toFixed(2)} l S`,
      `BT /F1 7 Tf 1 0 0 1 ${MARGIN.toFixed(2)} ${footY.toFixed(2)} Tm (${pdfEscape(left)}) Tj ET`,
      `BT /F1 7 Tf 1 0 0 1 ${(PAGE_WIDTH - MARGIN - 70).toFixed(2)} ${footY.toFixed(2)} Tm (Page ${pageIndex} of ${total}) Tj ET`,
    ].join("\n");
  };

  const finalPages = pages.map((content, index) =>
    [headerCommands(), content.join("\n"), footerCommands(index + 1, pages.length)].join("\n"),
  );

  const objects: Uint8Array[] = [];
  const addObject = (bytes: Uint8Array) => {
    objects.push(bytes);
    return objects.length;
  };
  const addTextObject = (body: string) => addObject(enc.encode(body));
  const catalogId = addTextObject("");
  const pagesId = addTextObject("");
  const font1Id = addTextObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const font2Id = addTextObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const logoBytes = decodeBase64(MURIVEST_LOGO_JPEG_BASE64);
  const logoHeader = enc.encode(
    `<< /Type /XObject /Subtype /Image /Width 220 /Height 202 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logoBytes.length} >>\nstream\n`,
  );
  const logoEnd = enc.encode("\nendstream");
  const logoId = addObject(concatBytes([logoHeader, logoBytes, logoEnd]));
  const pageIds: number[] = [];
  for (const content of finalPages) {
    const contentBytes = enc.encode(content);
    const stream = `<< /Length ${contentBytes.length} >>\nstream\n${content}\nendstream`;
    const contentId = addTextObject(stream);
    const pageId = addTextObject(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${font1Id} 0 R /F2 ${font2Id} 0 R >> /XObject << /Im1 ${logoId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }
  objects[catalogId - 1] = enc.encode(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  objects[pagesId - 1] = enc.encode(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`,
  );

  const chunks: Uint8Array[] = [enc.encode("%PDF-1.4\n")];
  const offsets: number[] = [0];
  let currentLength = chunks[0]!.length;
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(currentLength);
    const prefix = enc.encode(`${index + 1} 0 obj\n`);
    const suffix = enc.encode("\nendobj\n");
    chunks.push(prefix, objects[index]!, suffix);
    currentLength += prefix.length + objects[index]!.length + suffix.length;
  }
  const xrefOffset = currentLength;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index <= objects.length; index += 1) {
    xref += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(enc.encode(xref));
  return concatBytes(chunks);
}

function xmlEscape(value: unknown): string {
  return ascii(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildReportExcel(doc: ReportDocument): Uint8Array {
  const company = doc.company ?? doc.companies ?? {};
  const infoRows = [
    [company.legalName || "Murivest Group Ltd"],
    [`${company.entityType === "real_estate_company" ? "Real Estate & Property Services Company" : company.entityType || "Company"}`],
    [`KRA PIN: ${company.kraPin || "Registration pending"} | BRS Reg No: ${company.brsRegistrationNumber || "Registration pending"} | VAT: ${company.vatRegistrationNumber || "Registration pending"}`],
    [`${company.registeredAddress || company.physicalAddress || "Nairobi, Kenya"} | ${[company.phone, company.email, company.website].filter(Boolean).join(" | ")}`],
    [""],
    [doc.title],
    [doc.subtitle ?? ""],
    [`Generated ${doc.generatedAt ?? new Date().toISOString()}`],
    [company.reportRef ? `Ref: ${company.reportRef}` : ""],
    [company.preparedBy ? `Prepared by: ${company.preparedBy}` : ""],
    [company.dataSource ? `Source: ${company.dataSource}` : ""],
    [doc.complianceNotes ? `Compliance: ${doc.complianceNotes}` : ""],
  ];
  const sheets = doc.sections.map((section, index) => {
    const rows = [
      `<Row>${section.columns.map((c) => `<Cell><Data ss:Type="String">${xmlEscape(c)}</Data></Cell>`).join("")}</Row>`,
      ...section.rows.map(
        (row) =>
          `<Row>${row
            .map((cell) =>
              typeof cell === "number"
                ? `<Cell><Data ss:Type="Number">${cell}</Data></Cell>`
                : `<Cell><Data ss:Type="String">${xmlEscape(cell)}</Data></Cell>`,
            )
            .join("")}</Row>`,
      ),
    ].join("");
    const name = ascii(section.title || `Section ${index + 1}`)
      .slice(0, 30)
      .split("")
      .map((ch) => ("[]:*?/\\".includes(ch) ? " " : ch))
      .join("");
    return `<Worksheet ss:Name="${xmlEscape(name)}"><Table>${rows}</Table></Worksheet>`;
  });
  const infoRowsXml = infoRows
    .map((cells) => `<Row>${cells.map((cell) => `<Cell><Data ss:Type="String">${xmlEscape(cell)}</Data></Cell>`).join("")}</Row>`)
    .join("");
  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Worksheet ss:Name="Report Info"><Table>${infoRowsXml}</Table></Worksheet>
${sheets.join("\n")}
</Workbook>`;
  return enc.encode(xml);
}

export function buildReportCsv(doc: ReportDocument): Uint8Array {
  const company = doc.company ?? doc.companies ?? {};
  const escape = (value: unknown) => `"${ascii(formatCell(value)).replace(/"/g, '""')}"`;
  const lines: string[] = [
    escape(company.legalName || "Murivest Group Ltd"),
    escape(company.entityType === "real_estate_company" ? "Real Estate & Property Services Company" : company.entityType || "Company"),
    escape(`KRA PIN: ${company.kraPin || "Registration pending"} | BRS Reg No: ${company.brsRegistrationNumber || "Registration pending"} | VAT: ${company.vatRegistrationNumber || "Registration pending"}`),
    escape(`${company.registeredAddress || company.physicalAddress || "Nairobi, Kenya"} | ${[company.phone, company.email, company.website].filter(Boolean).join(" | ")}`),
    "",
    escape(doc.title),
    escape(doc.subtitle ?? ""),
    escape(`Generated ${doc.generatedAt ?? new Date().toISOString()}`),
    company.reportRef ? escape(`Ref: ${company.reportRef}`) : "",
    company.preparedBy ? escape(`Prepared by: ${company.preparedBy}`) : "",
    company.dataSource ? escape(`Source: ${company.dataSource}`) : "",
    "",
  ].filter((line) => line !== "");
  if (doc.complianceNotes) {
    lines.push(escape(`Compliance statement: ${doc.complianceNotes}`));
    lines.push("");
  }
  for (const section of doc.sections) {
    if (section.title) lines.push(escape(section.title));
    lines.push(section.columns.map(escape).join(","));
    for (const row of section.rows) lines.push(row.map(escape).join(","));
    lines.push("");
  }
  return enc.encode(`\ufeff${lines.join("\n")}`);
}
