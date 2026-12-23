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

            let page = pdfDoc.addPage([595.28, 841.89]); // A4 size
            let yPosition = 800;
            const margin = 50;
            const lineHeight = 16;
            const pageWidth = 495; // 595 - 2*50 margin

            // Clean and prepare content
            const cleanContent = this.cleanAndFormatText(content);
            const safeTitle = this.cleanAndFormatText(`${fileName || 'Documentation'} - Documentation`).replace(/\n/g, ' ');

            // Title (wrapped if long)
            const titleLines = this.wrapText(safeTitle, 44);
            for (const tLine of titleLines) {
                page.drawText(tLine, {
                    x: margin,
                    y: yPosition,
                    size: 18,
                    font: boldFont,
                    color: rgb(0.1, 0.1, 0.4)
                });
                yPosition -= 24;
            }
            yPosition -= 6;

            // Date
            page.drawText(`Generated: ${new Date().toLocaleDateString()}`, {
                x: margin,
                y: yPosition,
                size: 10,
                font: italicFont,
                color: rgb(0.4, 0.4, 0.4)
            });
            yPosition -= 36;

            // Process content line by line
            const lines = cleanContent.split('\n');

            for (let i = 0; i < lines.length; i++) {
                let line = lines[i];

                if (yPosition < 80) {
                    page = pdfDoc.addPage([595.28, 841.89]);
                    yPosition = 800;
                }

                if (!line.trim()) {
                    yPosition -= lineHeight / 3;
                    continue;
                }

                let currentFont = font;
                let fontSize = 11;
                let textColor = rgb(0, 0, 0);
                let indent = 0;

                if (line.startsWith('# ')) {
                    currentFont = boldFont;
                    fontSize = 16;
                    textColor = rgb(0.1, 0.1, 0.4);
                    line = line.substring(2);
                    yPosition -= 8;
                } else if (line.startsWith('## ')) {
                    currentFont = boldFont;
                    fontSize = 14;
                    textColor = rgb(0.2, 0.2, 0.5);
                    line = line.substring(3);
                    yPosition -= 6;
                } else if (line.startsWith('### ')) {
                    currentFont = boldFont;
                    fontSize = 12;
                    textColor = rgb(0.3, 0.3, 0.6);
                    line = line.substring(4);
                    yPosition -= 4;
                } else if (line.includes('**')) {
                    currentFont = boldFont;
                    line = line.replace(/\*\*/g, '');
                } else if (line.trim().startsWith('- ') || line.trim().startsWith('* ')) {
                    line = '- ' + line.trim().substring(2);
                    indent = 16;
                } else if (/^\d+\.\s/.test(line.trim())) {
                    indent = 16;
                } else if (line.trim().startsWith('```')) {
                    yPosition -= lineHeight / 2;
                    continue;
                } else if (line.startsWith('  ')) {
                    indent = 24;
                    fontSize = 10;
                    textColor = rgb(0.2, 0.2, 0.2);
                }

                const maxCharsPerLine = Math.max(20, Math.floor((pageWidth - indent) / (fontSize * 0.55)));
                const wrappedLines = this.wrapText(line, maxCharsPerLine);

                for (const wrappedLine of wrappedLines) {
                    if (yPosition < 80) {
                        page = pdfDoc.addPage([595.28, 841.89]);
                        yPosition = 800;
                    }

                    page.drawText(wrappedLine, {
                        x: margin + indent,
                        y: yPosition,
                        size: fontSize,
                        font: currentFont,
                        color: textColor,
                        maxWidth: pageWidth - indent
                    });

                    yPosition -= lineHeight;
                }
            }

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
