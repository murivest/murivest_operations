export type ReportSection = {
  title?: string;
  columns: string[];
  rows: (string | number | null | undefined)[][];
  widths?: number[];
};

export type ReportDocument = {
  title: string;
  subtitle?: string;
  generatedAt?: string;
  sections: ReportSection[];
};

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 34;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;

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

export function buildReportPdf(doc: ReportDocument): Uint8Array {
  type Page = string[];
  const pages: Page[] = [];
  let page: Page = [];
  let y = PAGE_HEIGHT - MARGIN;
  const newPage = () => {
    if (page.length) pages.push(page);
    page = [];
    y = PAGE_HEIGHT - MARGIN;
  };
  const ensure = (needed: number) => {
    if (y - needed < MARGIN + 18) newPage();
  };
  const text = (value: string, x: number, size: number, bold = false) => {
    page.push(`BT /${bold ? "F2" : "F1"} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${pdfEscape(value)}) Tj ET`);
  };
  const line = (x1: number, y1: number, x2: number, y2: number) => {
    page.push(`0.75 w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  };
  const rule = () => {
    page.push(`0.9 w ${MARGIN.toFixed(2)} ${y.toFixed(2)} m ${(PAGE_WIDTH - MARGIN).toFixed(2)} ${y.toFixed(2)} l S`);
  };

  // Header
  text(doc.title, MARGIN, 16, true);
  y -= 18;
  if (doc.subtitle) {
    text(doc.subtitle, MARGIN, 9);
    y -= 13;
  }
  text(`Generated ${doc.generatedAt ?? new Date().toISOString()}`, MARGIN, 8);
  y -= 16;
  rule();
  y -= 14;

  for (const section of doc.sections) {
    if (y < MARGIN + 60) newPage();
    if (section.title) {
      ensure(30);
      text(section.title, MARGIN, 11, true);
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
      const font = bold ? 8 : 8;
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

  if (page.length) pages.push(page);
  if (pages.length === 0) pages.push(["BT /F1 10 Tf 1 0 0 1 40 800 Tm (No data) Tj ET"]);

  const footerPages = pages.map((content, index) => {
    const footer = `BT /F1 8 Tf 1 0 0 1 ${PAGE_WIDTH - 110} ${MARGIN - 14} Tm (Page ${index + 1} of ${pages.length}) Tj ET`;
    return [...content, footer].join("\n");
  });

  const objects: string[] = [];
  const addObject = (body: string) => {
    objects.push(body);
    return objects.length;
  };
  const catalogId = addObject("");
  const pagesId = addObject("");
  const font1Id = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const font2Id = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const pageIds: number[] = [];
  for (const content of footerPages) {
    const stream = `<< /Length ${new TextEncoder().encode(content).length} >>\nstream\n${content}\nendstream`;
    const contentId = addObject(stream);
    const pageId = addObject(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${font1Id} 0 R /F2 ${font2Id} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(new TextEncoder().encode(pdf).length);
    pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = new TextEncoder().encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index <= objects.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

function xmlEscape(value: unknown): string {
  return ascii(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildReportExcel(doc: ReportDocument): Uint8Array {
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
    const name = ascii(section.title || `Section ${index + 1}`).slice(0, 30).replace(/[\[\]:*?/\\]/g, " ");
    return `<Worksheet ss:Name="${xmlEscape(name)}"><Table>${rows}</Table></Worksheet>`;
  });
  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Worksheet ss:Name="Report Info"><Table><Row><Cell><Data ss:Type="String">${xmlEscape(doc.title)}</Data></Cell></Row><Row><Cell><Data ss:Type="String">${xmlEscape(doc.subtitle ?? "")}</Data></Cell></Row><Row><Cell><Data ss:Type="String">${xmlEscape(`Generated ${doc.generatedAt ?? new Date().toISOString()}`)}</Data></Cell></Row></Table></Worksheet>
${sheets.join("\n")}
</Workbook>`;
  return new TextEncoder().encode(xml);
}

export function buildReportCsv(doc: ReportDocument): Uint8Array {
  const escape = (value: unknown) => `"${ascii(formatCell(value)).replace(/"/g, '""')}"`;
  const lines: string[] = [escape(doc.title), escape(doc.subtitle ?? ""), ""];
  for (const section of doc.sections) {
    if (section.title) lines.push(escape(section.title));
    lines.push(section.columns.map(escape).join(","));
    for (const row of section.rows) lines.push(row.map(escape).join(","));
    lines.push("");
  }
  return new TextEncoder().encode(`\ufeff${lines.join("\n")}`);
}
