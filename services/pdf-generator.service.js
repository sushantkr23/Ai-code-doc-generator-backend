import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import fs from 'fs';
import path from 'path';

class PDFGeneratorService {
    async generatePDFBuffer(content, fileName) {
        try {
            console.log('Starting PDF buffer generation for:', fileName);

            const pdfDoc = await PDFDocument.create();
            const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
            const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
            const italicFont = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
            const monoFont = await pdfDoc.embedFont(StandardFonts.Courier);

            const PAGE_W = 595.28; // A4
            const PAGE_H = 841.89;
            const margin = 46;
            const contentWidth = PAGE_W - margin * 2;
            const bottomMargin = 56;

            const colors = {
                brand: rgb(0.31, 0.27, 0.90),       // #4f46e5
                brandDark: rgb(0.11, 0.14, 0.30),   // deep navy
                heading: rgb(0.06, 0.09, 0.16),     // slate-900
                subHeading: rgb(0.22, 0.19, 0.64),  // indigo-800
                body: rgb(0.20, 0.25, 0.33),        // slate-700
                muted: rgb(0.42, 0.48, 0.56),       // slate-500
                border: rgb(0.85, 0.88, 0.92),      // slate-200
                codeBg: rgb(0.95, 0.96, 0.98),      // light slate
                codeText: rgb(0.12, 0.16, 0.23),
                tableHeaderBg: rgb(0.93, 0.94, 0.99)
            };

            let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
            let yPosition = PAGE_H - 42;

            const addNewPage = () => {
                page = pdfDoc.addPage([PAGE_W, PAGE_H]);
                yPosition = PAGE_H - 50;
                // Subtle top accent line on continuation pages
                page.drawRectangle({
                    x: 0,
                    y: PAGE_H - 5,
                    width: PAGE_W,
                    height: 5,
                    color: colors.brand
                });
            };

            const ensureSpace = (needed = 24) => {
                if (yPosition - needed < bottomMargin) {
                    addNewPage();
                }
            };

            // Cover banner header on page 1
            const safeTitle = this.cleanAndFormatText(String(fileName || 'Documentation')).replace(/\n/g, ' ');
            const titleLines = this.wrapText(safeTitle, 44);
            const bannerHeight = 66 + Math.max(0, titleLines.length - 1) * 22;

            page.drawRectangle({
                x: 0,
                y: PAGE_H - bannerHeight,
                width: PAGE_W,
                height: bannerHeight,
                color: colors.brandDark
            });
            page.drawRectangle({
                x: 0,
                y: PAGE_H - bannerHeight - 4,
                width: PAGE_W,
                height: 4,
                color: colors.brand
            });

            page.drawText('AI CODE DOCUMENTATION', {
                x: margin,
                y: PAGE_H - 24,
                size: 8.5,
                font: boldFont,
                color: rgb(0.65, 0.71, 0.99)
            });

            let titleY = PAGE_H - 46;
            for (const tLine of titleLines) {
                page.drawText(tLine, {
                    x: margin,
                    y: titleY,
                    size: 17,
                    font: boldFont,
                    color: rgb(1, 1, 1)
                });
                titleY -= 21;
            }

            yPosition = PAGE_H - bannerHeight - 26;
            page.drawText(`Generated on ${new Date().toLocaleDateString()}  |  DocGen AI`, {
                x: margin,
                y: yPosition,
                size: 9,
                font: italicFont,
                color: colors.muted
            });
            yPosition -= 22;

            const cleanContent = this.cleanAndFormatText(content);
            const lines = cleanContent.split('\n');
            let inCodeBlock = false;

            for (let i = 0; i < lines.length; i++) {
                let rawLine = lines[i];
                const trimmed = rawLine.trim();

                // Toggle fenced code blocks
                if (trimmed.startsWith('```')) {
                    inCodeBlock = !inCodeBlock;
                    yPosition -= 6;
                    continue;
                }

                // Render code block lines inside subtle shaded box
                if (inCodeBlock) {
                    const codeLines = this.wrapText(rawLine.replace(/\r/g, ''), 82);
                    for (const cLine of codeLines) {
                        ensureSpace(15);
                        page.drawRectangle({
                            x: margin,
                            y: yPosition - 3,
                            width: contentWidth,
                            height: 14,
                            color: colors.codeBg
                        });
                        page.drawRectangle({
                            x: margin,
                            y: yPosition - 3,
                            width: 3,
                            height: 14,
                            color: colors.brand
                        });
                        page.drawText(cLine || ' ', {
                            x: margin + 10,
                            y: yPosition,
                            size: 8.5,
                            font: monoFont,
                            color: colors.codeText
                        });
                        yPosition -= 13.5;
                    }
                    continue;
                }

                if (!trimmed) {
                    yPosition -= 7;
                    continue;
                }

                // Horizontal rule
                if (/^[-*_]{3,}$/.test(trimmed)) {
                    ensureSpace(14);
                    page.drawLine({
                        start: { x: margin, y: yPosition },
                        end: { x: PAGE_W - margin, y: yPosition },
                        thickness: 0.8,
                        color: colors.border
                    });
                    yPosition -= 12;
                    continue;
                }

                // Markdown table row
                if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
                    const cells = trimmed
                        .slice(1, -1)
                        .split('|')
                        .map(c => c.replace(/\*\*/g, '').replace(/`/g, '').trim());
                    // Skip separator rows like |---|---|
                    if (cells.every(c => /^:?-{2,}:?$/.test(c))) {
                        continue;
                    }
                    const nextTrimmed = (lines[i + 1] || '').trim();
                    const isHeaderRow = /^\|[\s:-]+\|/.test(nextTrimmed);
                    const colCount = Math.max(1, cells.length);
                    const colWidth = contentWidth / colCount;

                    ensureSpace(20);
                    if (isHeaderRow) {
                        page.drawRectangle({
                            x: margin,
                            y: yPosition - 4,
                            width: contentWidth,
                            height: 18,
                            color: colors.tableHeaderBg
                        });
                    }
                    cells.forEach((cellText, idx) => {
                        const maxChars = Math.max(8, Math.floor((colWidth - 8) / 5.2));
                        const shortText = cellText.length > maxChars ? cellText.slice(0, maxChars - 1) + '.' : cellText;
                        page.drawText(shortText, {
                            x: margin + idx * colWidth + 5,
                            y: yPosition,
                            size: 8.8,
                            font: isHeaderRow ? boldFont : font,
                            color: isHeaderRow ? colors.brandDark : colors.body
                        });
                    });
                    page.drawLine({
                        start: { x: margin, y: yPosition - 4 },
                        end: { x: PAGE_W - margin, y: yPosition - 4 },
                        thickness: 0.5,
                        color: colors.border
                    });
                    yPosition -= 17;
                    continue;
                }

                let currentFont = font;
                let fontSize = 10.2;
                let textColor = colors.body;
                let indent = 0;
                let lineGap = 14.8;
                let displayLine = rawLine;

                if (trimmed.startsWith('#### ')) {
                    currentFont = boldFont;
                    fontSize = 11;
                    textColor = colors.subHeading;
                    displayLine = trimmed.substring(5).replace(/\*\*/g, '');
                    yPosition -= 5;
                    ensureSpace(20);
                } else if (trimmed.startsWith('### ')) {
                    currentFont = boldFont;
                    fontSize = 12;
                    textColor = colors.subHeading;
                    displayLine = trimmed.substring(4).replace(/\*\*/g, '');
                    yPosition -= 7;
                    ensureSpace(22);
                } else if (trimmed.startsWith('## ')) {
                    currentFont = boldFont;
                    fontSize = 13.5;
                    textColor = colors.brandDark;
                    displayLine = trimmed.substring(3).replace(/\*\*/g, '');
                    yPosition -= 10;
                    ensureSpace(28);
                    page.drawLine({
                        start: { x: margin, y: yPosition - 3 },
                        end: { x: PAGE_W - margin, y: yPosition - 3 },
                        thickness: 0.8,
                        color: colors.border
                    });
                    lineGap = 18;
                } else if (trimmed.startsWith('# ')) {
                    currentFont = boldFont;
                    fontSize = 15.5;
                    textColor = colors.heading;
                    displayLine = trimmed.substring(2).replace(/\*\*/g, '');
                    yPosition -= 12;
                    ensureSpace(30);
                    lineGap = 20;
                } else if (trimmed.startsWith('> ')) {
                    currentFont = italicFont;
                    fontSize = 9.8;
                    textColor = colors.muted;
                    displayLine = trimmed.substring(2).replace(/\*\*/g, '');
                    indent = 14;
                } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                    displayLine = '• ' + trimmed.substring(2).replace(/\*\*/g, '');
                    indent = 14;
                } else if (/^\d+\.\s/.test(trimmed)) {
                    displayLine = trimmed.replace(/\*\*/g, '');
                    indent = 14;
                } else if (trimmed.startsWith('**') && trimmed.endsWith('**')) {
                    currentFont = boldFont;
                    displayLine = trimmed.slice(2, -2);
                } else {
                    displayLine = trimmed.replace(/\*\*/g, '').replace(/\*/g, '');
                }

                // Replace bullet glyph for WinAnsi safety
                displayLine = displayLine.replace(/•/g, '-');

                const maxCharsPerLine = Math.max(24, Math.floor((contentWidth - indent) / (fontSize * 0.52)));
                const wrappedLines = this.wrapText(displayLine, maxCharsPerLine);

                for (const wrappedLine of wrappedLines) {
                    ensureSpace(lineGap + 4);
                    page.drawText(wrappedLine, {
                        x: margin + indent,
                        y: yPosition,
                        size: fontSize,
                        font: currentFont,
                        color: textColor,
                        maxWidth: contentWidth - indent
                    });
                    yPosition -= lineGap;
                }
            }

            // Add footers with page numbers to every page
            const allPages = pdfDoc.getPages();
            allPages.forEach((p, index) => {
                p.drawLine({
                    start: { x: margin, y: 36 },
                    end: { x: PAGE_W - margin, y: 36 },
                    thickness: 0.5,
                    color: colors.border
                });
                p.drawText('Generated by AI Code Documentation Generator', {
                    x: margin,
                    y: 23,
                    size: 8,
                    font,
                    color: colors.muted
                });
                const pageLabel = `Page ${index + 1} of ${allPages.length}`;
                p.drawText(pageLabel, {
                    x: PAGE_W - margin - 52,
                    y: 23,
                    size: 8,
                    font,
                    color: colors.muted
                });
            });

            const pdfBytes = await pdfDoc.save();
            const buffer = Buffer.from(pdfBytes);
            const timestamp = Date.now();
            const cleanFileName = this.cleanFileName(fileName || 'documentation');
            const pdfFileName = `${cleanFileName}_${timestamp}.pdf`;

            console.log('PDF buffer generated:', pdfFileName, `${(buffer.length / 1024).toFixed(2)} KB`);

            return {
                buffer,
                fileName: pdfFileName,
                size: buffer.length
            };
        } catch (error) {
            console.error('PDF buffer generation error:', error);
            throw new Error(`PDF generation failed: ${error.message}`);
        }
    }

    async generatePDF(content, fileName) {
        try {
            const { buffer, fileName: pdfFileName, size } = await this.generatePDFBuffer(content, fileName);
            const uploadsDir = path.join(process.cwd(), 'uploads', 'docs');

            if (!fs.existsSync(uploadsDir)) {
                fs.mkdirSync(uploadsDir, { recursive: true });
            }

            const filePath = path.join(uploadsDir, pdfFileName);
            fs.writeFileSync(filePath, buffer);

            console.log('PDF saved locally:', filePath);

            return {
                filePath,
                fileName: pdfFileName,
                size,
                buffer
            };
        } catch (error) {
            console.error('PDF generation error:', error);
            throw new Error(`PDF generation failed: ${error.message}`);
        }
    }

    wrapText(text, maxChars) {
        if (!text) return [''];
        if (text.length <= maxChars) {
            return [text];
        }

        const words = text.split(' ');
        const lines = [];
        let currentLine = '';

        for (const word of words) {
            // Break single very long words (e.g., URLs/hashes) so they never overflow
            if (word.length > maxChars) {
                if (currentLine) {
                    lines.push(currentLine);
                    currentLine = '';
                }
                for (let i = 0; i < word.length; i += maxChars) {
                    lines.push(word.slice(i, i + maxChars));
                }
                continue;
            }

            const testLine = currentLine ? `${currentLine} ${word}` : word;
            if (testLine.length <= maxChars) {
                currentLine = testLine;
            } else {
                if (currentLine) {
                    lines.push(currentLine);
                }
                currentLine = word;
            }
        }

        if (currentLine) {
            lines.push(currentLine);
        }

        return lines.length > 0 ? lines : [text];
    }

    cleanAndFormatText(text) {
        if (!text) return 'No content available';

        return String(text)
            .replace(/```\w+/g, '```')
            .replace(/`([^`]+)`/g, '$1')
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
            .replace(/\r\n/g, '\n')
            .replace(/\t/g, '  ')
            // Normalize common typographic punctuation before stripping non-ASCII
            .replace(/[•●◦]/g, '- ')
            .replace(/[—–]/g, '-')
            .replace(/[‘’]/g, "'")
            .replace(/[“”]/g, '"')
            .replace(/→/g, '->')
            .replace(/←/g, '<-')
            .replace(/[^\x20-\x7E\n]/g, '')
            .replace(/ {3,}/g, '  ')
            .trim();
    }

    cleanFileName(fileName) {
        return String(fileName || 'documentation')
            .replace(/[^a-zA-Z0-9\-_]/g, '_')
            .replace(/_+/g, '_')
            .replace(/^_|_$/g, '')
            .toLowerCase() || 'documentation';
    }
}

export default new PDFGeneratorService();
