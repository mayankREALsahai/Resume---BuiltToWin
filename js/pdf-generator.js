import { PAPER_SIZES, EMBED_MARKER_START, EMBED_MARKER_END } from './constants.js';
import { sanitizeUrl, displayUrl, toExportJson } from './state.js';

// Approximate character width factor for Helvetica (in units of fontSize)
function charWidthFactor(ch, isBold) {
  const narrow = 'ijlI1.,;:\'|!()[] ';
  const wide = 'mwMW@#%&QOGD';
  let w = 0.52;
  if (narrow.includes(ch)) w = 0.28;
  else if (wide.includes(ch)) w = 0.78;
  else if (ch >= 'A' && ch <= 'Z') w = 0.64;
  return isBold ? w * 1.05 : w;
}

function measureText(text, fontSize, isBold = false) {
  let sum = 0;
  for (let i = 0; i < text.length; i++) {
    sum += charWidthFactor(text[i], isBold) * fontSize;
  }
  return sum;
}

// Convert JS string to WinAnsi-safe PDF string and collect unsupported chars
function toWinAnsiSafe(str, unsupportedSet) {
  let out = '';
  for (const ch of String(str || '')) {
    const code = ch.charCodeAt(0);
    if (code === 0x2013 || code === 0x2014) {
      out += '-';
    } else if (code === 0x2018 || code === 0x2019) {
      out += "'";
    } else if (code === 0x201c || code === 0x201d) {
      out += '"';
    } else if (code === 0x2022) {
      out += '-';
    } else if (code >= 32 && code <= 255) {
      out += ch;
    } else if (code === 9 || code === 10 || code === 13) {
      out += ' ';
    } else {
      unsupportedSet.add(ch);
      out += '?';
    }
  }
  return out;
}

function pdfEscape(str) {
  return str.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapText(text, maxWidth, fontSize, isBold = false) {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = current + ' ' + words[i];
    if (measureText(candidate, fontSize, isBold) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

export function getOrderedSections(resume) {
  const hasExp = resume.experience.some((e) => e.company.trim() || e.roles.some((r) => r.title.trim()));
  if (hasExp) {
    return ['summary', 'skills', 'experience', 'projects', 'education', 'certifications', 'achievements'];
  }
  // Auto-promote Projects above Education when Experience is empty
  return ['summary', 'skills', 'projects', 'education', 'certifications', 'achievements'];
}

export function generatePdf(resume) {
  const paper = PAPER_SIZES[resume.paperSize] || PAPER_SIZES.A4;
  const pageW = paper.widthPt;
  const pageH = paper.heightPt;
  const marginX = 42;
  const marginTop = 40;
  const marginBottom = 40;
  const contentW = pageW - marginX * 2;

  const unsupportedSet = new Set();
  const safe = (s) => toWinAnsiSafe(s, unsupportedSet);

  const pages = []; // [{ ops: string[], annots: [] }]
  const plainLines = [];

  function newPage() {
    const p = { ops: [], annots: [] };
    pages.push(p);
    return p;
  }

  let page = newPage();
  let y = pageH - marginTop;

  function ensureSpace(needed) {
    if (y - needed < marginBottom) {
      page = newPage();
      y = pageH - marginTop;
    }
  }

  function drawText(text, x, yPos, { font = 'F1', size = 10, color = '0 0 0' } = {}) {
    const clean = pdfEscape(safe(text));
    page.ops.push(`BT /${font} ${size} Tf ${color} rg ${x.toFixed(2)} ${yPos.toFixed(2)} Td (${clean}) Tj ET`);
  }

  function drawRule(yPos) {
    page.ops.push(`0.6 w 0.2 0.2 0.2 RG ${marginX.toFixed(2)} ${yPos.toFixed(2)} m ${(pageW - marginX).toFixed(2)} ${yPos.toFixed(2)} l S`);
  }

  function drawSectionHeading(title) {
    ensureSpace(28);
    y -= 8;
    const upper = title.toUpperCase();
    drawText(upper, marginX, y, { font: 'F2', size: 10.5, color: '0.08 0.14 0.28' });
    plainLines.push('', upper);
    y -= 4;
    drawRule(y);
    y -= 13;
  }

  function drawParagraph(text, { indent = 0, font = 'F1', size = 10, lineHeight = 13.5, bullet = false } = {}) {
    const prefix = bullet ? '- ' : '';
    const prefixW = bullet ? measureText('- ', size, false) : 0;
    const lines = wrapText(safe(text), contentW - indent - prefixW, size, font === 'F2');
    lines.forEach((line, idx) => {
      ensureSpace(lineHeight);
      if (bullet && idx === 0) {
        drawText(prefix + line, marginX + indent, y, { font, size });
        plainLines.push('  - ' + line);
      } else {
        drawText(line, marginX + indent + (bullet ? prefixW : 0), y, { font, size });
        plainLines.push((bullet ? '    ' : '') + line);
      }
      y -= lineHeight;
    });
  }

  function drawSkillGroup(category, items, { size = 9.8, lineHeight = 13.5 } = {}) {
    const cat = category.trim();
    const itemsText = items.join(', ');
    if (!cat) {
      drawParagraph(itemsText, { size, lineHeight });
      return;
    }

    const catLabel = safe(`${cat}: `);
    const catW = measureText(catLabel, size, true);
    const words = safe(itemsText).split(/\s+/).filter(Boolean);
    const lines = [];
    let current = '';
    let currentMax = contentW - catW; // first line starts after the bold label
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureText(candidate, size, false) <= currentMax) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
        currentMax = contentW; // following lines use full width
      }
    }
    if (current) lines.push(current);

    lines.forEach((line, idx) => {
      ensureSpace(lineHeight);
      if (idx === 0) {
        drawText(catLabel, marginX, y, { font: 'F2', size });
        drawText(line, marginX + catW, y, { font: 'F1', size });
        plainLines.push(`${cat}: ${line}`);
      } else {
        drawText(line, marginX, y, { font: 'F1', size });
        plainLines.push(line);
      }
      y -= lineHeight;
    });
  }

  // --- HEADER ---
  const fullName = resume.basics.fullName.trim();
  if (fullName) {
    drawText(fullName, marginX, y, { font: 'F2', size: 18, color: '0.05 0.09 0.18' });
    plainLines.push(fullName);
    y -= 18;
  }

  const contactParts = [
    resume.basics.location.trim(),
    resume.basics.phone.trim(),
    resume.basics.email.trim()
  ].filter(Boolean);

  if (contactParts.length) {
    const line = contactParts.join('  |  ');
    drawText(line, marginX, y, { font: 'F1', size: 9.5, color: '0.2 0.2 0.2' });
    plainLines.push(line);
    y -= 13;
  }

  const validLinks = resume.basics.links.filter((l) => l.url && l.url.trim());
  if (validLinks.length) {
    let lx = marginX;
    const linkLineTexts = [];
    validLinks.forEach((l, idx) => {
      const label = (l.label || l.type || '').trim();
      const shown = displayUrl(l.url);
      const text = label && label.toLowerCase() !== 'custom' ? `${label}: ${shown}` : shown;
      const w = measureText(text, 9, false);
      if (lx + w > pageW - marginX && lx > marginX) {
        y -= 12;
        lx = marginX;
      }
      drawText(text, lx, y, { font: 'F1', size: 9, color: '0.1 0.32 0.65' });
      const href = sanitizeUrl(l.url);
      if (href) {
        page.annots.push({ rect: [lx, y - 2, lx + w, y + 9], uri: href });
      }
      linkLineTexts.push(text);
      lx += w;
      if (idx < validLinks.length - 1) {
        const sep = '  |  ';
        drawText(sep, lx, y, { font: 'F1', size: 9, color: '0.4 0.4 0.4' });
        lx += measureText(sep, 9, false);
      }
    });
    plainLines.push(linkLineTexts.join(' | '));
    y -= 14;
  }

  // --- SECTIONS ---
  const order = getOrderedSections(resume);

  for (const sec of order) {
    if (sec === 'summary' && resume.basics.summary.trim()) {
      drawSectionHeading('Summary');
      drawParagraph(resume.basics.summary.trim());
      y -= 4;
    }

    if (sec === 'skills') {
      const filledSkills = resume.skills.filter((s) => s.items.length > 0);
      if (filledSkills.length) {
        drawSectionHeading('Skills');
        for (const group of filledSkills) {
          drawSkillGroup(group.category, group.items, { size: 9.8, lineHeight: 13.5 });
        }
        y -= 4;
      }
    }

    if (sec === 'experience') {
      const filledExp = resume.experience.filter((e) => e.company.trim() || e.roles.some((r) => r.title.trim()));
      if (filledExp.length) {
        drawSectionHeading('Experience');
        for (const exp of filledExp) {
          ensureSpace(26);
          const compHeader = [exp.company.trim(), exp.location.trim()].filter(Boolean).join(' — ');
          if (compHeader) {
            drawText(compHeader, marginX, y, { font: 'F2', size: 10.5 });
            plainLines.push(compHeader);
            y -= 13.5;
          }
          for (const role of exp.roles) {
            ensureSpace(16);
            const dateStr = [role.startDate.trim(), role.present ? 'Present' : role.endDate.trim()].filter(Boolean).join(' - ');
            const titleText = role.title.trim();
            if (titleText) {
              drawText(titleText, marginX, y, { font: 'F3', size: 10 });
            }
            if (dateStr) {
              const dw = measureText(dateStr, 9.5, false);
              drawText(dateStr, pageW - marginX - dw, y, { font: 'F1', size: 9.5, color: '0.25 0.25 0.25' });
            }
            if (titleText || dateStr) {
              plainLines.push(`${titleText}${dateStr ? ' | ' + dateStr : ''}`);
              y -= 13;
            }
            for (const b of role.bullets.filter((x) => x.trim())) {
              drawParagraph(b.trim(), { indent: 6, bullet: true, size: 9.8, lineHeight: 13.2 });
            }
            y -= 3;
          }
          y -= 3;
        }
      }
    }

    if (sec === 'projects') {
      const filledProj = resume.projects.filter((p) => p.name.trim());
      if (filledProj.length) {
        drawSectionHeading('Projects');
        for (const p of filledProj) {
          ensureSpace(24);
          const left = [p.name.trim(), p.stack.trim()].filter(Boolean).join(' | ');
          const dateStr = [p.startDate.trim(), p.endDate.trim()].filter(Boolean).join(' - ');
          drawText(left, marginX, y, { font: 'F2', size: 10 });
          if (dateStr) {
            const dw = measureText(dateStr, 9.5, false);
            drawText(dateStr, pageW - marginX - dw, y, { font: 'F1', size: 9.5, color: '0.25 0.25 0.25' });
          }
          plainLines.push(`${left}${dateStr ? ' | ' + dateStr : ''}`);
          y -= 13;
          if (p.url.trim()) {
            const shown = displayUrl(p.url);
            drawText(shown, marginX, y, { font: 'F1', size: 9, color: '0.1 0.32 0.65' });
            const href = sanitizeUrl(p.url);
            if (href) {
              page.annots.push({ rect: [marginX, y - 2, marginX + measureText(shown, 9, false), y + 9], uri: href });
            }
            plainLines.push(shown);
            y -= 12.5;
          }
          for (const b of p.bullets.filter((x) => x.trim())) {
            drawParagraph(b.trim(), { indent: 6, bullet: true, size: 9.8, lineHeight: 13.2 });
          }
          y -= 4;
        }
      }
    }

    if (sec === 'education') {
      const filledEdu = resume.education.filter((ed) => ed.institution.trim() || ed.degree.trim());
      if (filledEdu.length) {
        drawSectionHeading('Education');
        for (const ed of filledEdu) {
          ensureSpace(24);
          const deg = [ed.degree.trim(), ed.field.trim()].filter(Boolean).join(', ');
          const dateStr = [ed.startDate.trim(), ed.endDate.trim()].filter(Boolean).join(' - ');
          drawText(ed.institution.trim() || deg, marginX, y, { font: 'F2', size: 10 });
          if (dateStr) {
            const dw = measureText(dateStr, 9.5, false);
            drawText(dateStr, pageW - marginX - dw, y, { font: 'F1', size: 9.5, color: '0.25 0.25 0.25' });
          }
          plainLines.push(`${ed.institution.trim()} | ${deg}${dateStr ? ' | ' + dateStr : ''}`);
          y -= 13;
          const sub = [deg, ed.location.trim(), ed.gpa.trim() ? `GPA: ${ed.gpa.trim()}` : ''].filter(Boolean).join('  |  ');
          if (sub) {
            drawText(sub, marginX, y, { font: 'F1', size: 9.5, color: '0.2 0.2 0.2' });
            plainLines.push(sub);
            y -= 13;
          }
          y -= 3;
        }
      }
    }

    if (sec === 'certifications') {
      const filledCerts = resume.certifications.filter((c) => c.name.trim());
      if (filledCerts.length) {
        drawSectionHeading('Certifications');
        for (const c of filledCerts) {
          ensureSpace(16);
          const parts = [c.name.trim(), c.issuer.trim(), c.credentialId.trim() ? `ID: ${c.credentialId.trim()}` : ''].filter(Boolean);
          const left = parts.join(' — ');
          drawText(left, marginX, y, { font: 'F1', size: 9.8 });
          if (c.date.trim()) {
            const dw = measureText(c.date.trim(), 9.5, false);
            drawText(c.date.trim(), pageW - marginX - dw, y, { font: 'F1', size: 9.5, color: '0.25 0.25 0.25' });
          }
          plainLines.push(`${left}${c.date.trim() ? ' | ' + c.date.trim() : ''}`);
          y -= 13.5;
        }
        y -= 3;
      }
    }

    if (sec === 'achievements') {
      const filledAch = resume.achievements.filter((a) => a.trim());
      if (filledAch.length) {
        drawSectionHeading('Achievements');
        for (const a of filledAch) {
          drawParagraph(a.trim(), { indent: 6, bullet: true, size: 9.8, lineHeight: 13.2 });
        }
      }
    }
  }

  // --- ASSEMBLE PDF 1.4 OBJECTS ---
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  const font1Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const font2Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const font3Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>');

  const pagesId = addObj(''); // placeholder
  const pageIds = [];

  for (const p of pages) {
    const stream = p.ops.join('\n');
    const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const annotIds = p.annots.map((a) =>
      addObj(
        `<< /Type /Annot /Subtype /Link /Rect [${a.rect.map((n) => n.toFixed(2)).join(' ')}] /Border [0 0 0] /A << /Type /Action /S /URI /URI (${pdfEscape(a.uri)}) >> >>`
      )
    );
    const annotsEntry = annotIds.length ? ` /Annots [${annotIds.map((id) => `${id} 0 R`).join(' ')}]` : '';
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /Font << /F1 ${font1Id} 0 R /F2 ${font2Id} 0 R /F3 ${font3Id} 0 R >> >> /Contents ${contentId} 0 R${annotsEntry} >>`
    );
    pageIds.push(pageId);
  }

  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  const infoId = addObj(`<< /Title (${pdfEscape(safe(resume.projectName || 'Resume'))}) /Producer (resumesBuiltToWin) >>`);

  // Embed base64-encoded JSON for 100% lossless round-trip re-import
  const jsonStr = JSON.stringify(toExportJson(resume));
  const jsonB64 = btoa(unescape(encodeURIComponent(jsonStr)));

  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  pdf += `%${EMBED_MARKER_START}${jsonB64}${EMBED_MARKER_END}\n`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) {
    bytes[i] = pdf.charCodeAt(i) & 0xff;
  }

  return {
    bytes,
    pageCount: pages.length,
    unsupportedChars: Array.from(unsupportedSet),
    plainText: plainLines.join('\n').trim()
  };
}
