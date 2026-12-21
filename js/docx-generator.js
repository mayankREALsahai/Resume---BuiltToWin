import { PAPER_SIZES } from './constants.js';
import { sanitizeUrl, displayUrl, toExportJson } from './state.js';
import { getOrderedSections } from './pdf-generator.js';
import { createZip } from './zip.js';

function xmlEsc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function run(text, { bold = false, italic = false, size = 20, color = '000000' } = {}) {
  const b = bold ? '<w:b/>' : '';
  const i = italic ? '<w:i/>' : '';
  return `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>${b}${i}<w:color w:val="${color}"/><w:sz w:val="${size}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`;
}

function para(content, { spaceBefore = 0, spaceAfter = 60, borderBottom = false, indentLeft = 0 } = {}) {
  const pbdr = borderBottom
    ? '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="333333"/></w:pBdr>'
    : '';
  const ind = indentLeft ? `<w:ind w:left="${indentLeft}"/>` : '';
  return `<w:p><w:pPr><w:spacing w:before="${spaceBefore}" w:after="${spaceAfter}"/>${pbdr}${ind}</w:pPr>${content}</w:p>`;
}

export function generateDocx(resume) {
  const paper = PAPER_SIZES[resume.paperSize] || PAPER_SIZES.A4;
  const rels = [];
  let relCounter = 1;
  const plainLines = [];

  function addLinkRel(url) {
    const id = `rIdLink${relCounter++}`;
    rels.push({ id, target: url });
    return id;
  }

  function hyperlinkRun(text, url, size = 18) {
    const href = sanitizeUrl(url);
    if (!href) return run(text, { size, color: '1A52A6' });
    const rId = addLinkRel(href);
    return `<w:hyperlink r:id="${rId}">${run(text, { size, color: '1A52A6' })}</w:hyperlink>`;
  }

  const body = [];

  function sectionHeading(title) {
    const upper = title.toUpperCase();
    body.push(para(run(upper, { bold: true, size: 21, color: '142447' }), { spaceBefore: 140, spaceAfter: 60, borderBottom: true }));
    plainLines.push('', upper);
  }

  // --- HEADER ---
  const fullName = resume.basics.fullName.trim();
  if (fullName) {
    body.push(para(run(fullName, { bold: true, size: 36, color: '0D172E' }), { spaceAfter: 40 }));
    plainLines.push(fullName);
  }

  const contactParts = [
    resume.basics.location.trim(),
    resume.basics.phone.trim(),
    resume.basics.email.trim()
  ].filter(Boolean);

  if (contactParts.length) {
    const line = contactParts.join('  |  ');
    body.push(para(run(line, { size: 19, color: '333333' }), { spaceAfter: 40 }));
    plainLines.push(line);
  }

  const validLinks = resume.basics.links.filter((l) => l.url && l.url.trim());
  if (validLinks.length) {
    const linkRuns = [];
    const linkTexts = [];
    validLinks.forEach((l, idx) => {
      const label = (l.label || l.type || '').trim();
      const shown = displayUrl(l.url);
      const text = label && label.toLowerCase() !== 'custom' ? `${label}: ${shown}` : shown;
      linkRuns.push(hyperlinkRun(text, l.url, 18));
      linkTexts.push(text);
      if (idx < validLinks.length - 1) {
        linkRuns.push(run('  |  ', { size: 18, color: '666666' }));
      }
    });
    body.push(para(linkRuns.join(''), { spaceAfter: 80 }));
    plainLines.push(linkTexts.join(' | '));
  }

  // --- SECTIONS ---
  const order = getOrderedSections(resume);

  for (const sec of order) {
    if (sec === 'summary' && resume.basics.summary.trim()) {
      sectionHeading('Summary');
      body.push(para(run(resume.basics.summary.trim(), { size: 20 }), { spaceAfter: 80 }));
      plainLines.push(resume.basics.summary.trim());
    }

    if (sec === 'skills') {
      const filledSkills = resume.skills.filter((s) => s.items.length > 0);
      if (filledSkills.length) {
        sectionHeading('Skills');
        for (const group of filledSkills) {
          const runs = group.category.trim()
            ? run(`${group.category.trim()}: `, { bold: true, size: 19 }) + run(group.items.join(', '), { size: 19 })
            : run(group.items.join(', '), { size: 19 });
          body.push(para(runs, { spaceAfter: 40 }));
          plainLines.push(`${group.category.trim() ? group.category.trim() + ': ' : ''}${group.items.join(', ')}`);
        }
      }
    }

    if (sec === 'experience') {
      const filledExp = resume.experience.filter((e) => e.company.trim() || e.roles.some((r) => r.title.trim()));
      if (filledExp.length) {
        sectionHeading('Experience');
        for (const exp of filledExp) {
          const compHeader = [exp.company.trim(), exp.location.trim()].filter(Boolean).join(' — ');
          if (compHeader) {
            body.push(para(run(compHeader, { bold: true, size: 21 }), { spaceBefore: 60, spaceAfter: 20 }));
            plainLines.push(compHeader);
          }
          for (const role of exp.roles) {
            const dateStr = [role.startDate.trim(), role.present ? 'Present' : role.endDate.trim()].filter(Boolean).join(' - ');
            const roleRuns = [
              role.title.trim() ? run(role.title.trim(), { italic: true, size: 20 }) : '',
              dateStr ? run(`   |   ${dateStr}`, { size: 19, color: '444444' }) : ''
            ].join('');
            if (roleRuns) {
              body.push(para(roleRuns, { spaceAfter: 40 }));
              plainLines.push(`${role.title.trim()}${dateStr ? ' | ' + dateStr : ''}`);
            }
            for (const b of role.bullets.filter((x) => x.trim())) {
              body.push(para(run(`- ${b.trim()}`, { size: 19 }), { indentLeft: 240, spaceAfter: 30 }));
              plainLines.push(`  - ${b.trim()}`);
            }
          }
        }
      }
    }

    if (sec === 'projects') {
      const filledProj = resume.projects.filter((p) => p.name.trim());
      if (filledProj.length) {
        sectionHeading('Projects');
        for (const p of filledProj) {
          const left = [p.name.trim(), p.stack.trim()].filter(Boolean).join(' | ');
          const dateStr = [p.startDate.trim(), p.endDate.trim()].filter(Boolean).join(' - ');
          const headerRuns = run(left, { bold: true, size: 20 }) + (dateStr ? run(`   |   ${dateStr}`, { size: 19, color: '444444' }) : '');
          body.push(para(headerRuns, { spaceBefore: 60, spaceAfter: 20 }));
          plainLines.push(`${left}${dateStr ? ' | ' + dateStr : ''}`);
          if (p.url.trim()) {
            body.push(para(hyperlinkRun(displayUrl(p.url), p.url, 18), { spaceAfter: 30 }));
            plainLines.push(displayUrl(p.url));
          }
          for (const b of p.bullets.filter((x) => x.trim())) {
            body.push(para(run(`- ${b.trim()}`, { size: 19 }), { indentLeft: 240, spaceAfter: 30 }));
            plainLines.push(`  - ${b.trim()}`);
          }
        }
      }
    }

    if (sec === 'education') {
      const filledEdu = resume.education.filter((ed) => ed.institution.trim() || ed.degree.trim());
      if (filledEdu.length) {
        sectionHeading('Education');
        for (const ed of filledEdu) {
          const deg = [ed.degree.trim(), ed.field.trim()].filter(Boolean).join(', ');
          const dateStr = [ed.startDate.trim(), ed.endDate.trim()].filter(Boolean).join(' - ');
          body.push(
            para(
              run(ed.institution.trim() || deg, { bold: true, size: 20 }) +
                (dateStr ? run(`   |   ${dateStr}`, { size: 19, color: '444444' }) : ''),
              { spaceBefore: 60, spaceAfter: 20 }
            )
          );
          plainLines.push(`${ed.institution.trim()} | ${deg}${dateStr ? ' | ' + dateStr : ''}`);
          const sub = [deg, ed.location.trim(), ed.gpa.trim() ? `GPA: ${ed.gpa.trim()}` : ''].filter(Boolean).join('  |  ');
          if (sub) {
            body.push(para(run(sub, { size: 19, color: '333333' }), { spaceAfter: 40 }));
            plainLines.push(sub);
          }
        }
      }
    }

    if (sec === 'certifications') {
      const filledCerts = resume.certifications.filter((c) => c.name.trim());
      if (filledCerts.length) {
        sectionHeading('Certifications');
        for (const c of filledCerts) {
          const left = [c.name.trim(), c.issuer.trim(), c.credentialId.trim() ? `ID: ${c.credentialId.trim()}` : '']
            .filter(Boolean)
            .join(' — ');
          body.push(
            para(
              run(left, { size: 19 }) + (c.date.trim() ? run(`   |   ${c.date.trim()}`, { size: 19, color: '444444' }) : ''),
              { spaceAfter: 40 }
            )
          );
          plainLines.push(`${left}${c.date.trim() ? ' | ' + c.date.trim() : ''}`);
        }
      }
    }

    if (sec === 'achievements') {
      const filledAch = resume.achievements.filter((a) => a.trim());
      if (filledAch.length) {
        sectionHeading('Achievements');
        for (const a of filledAch) {
          body.push(para(run(`- ${a.trim()}`, { size: 19 }), { indentLeft: 240, spaceAfter: 30 }));
          plainLines.push(`  - ${a.trim()}`);
        }
      }
    }
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${body.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="${paper.widthTwips}" w:h="${paper.heightTwips}"/>
      <w:pgMar w:top="720" w:right="840" w:bottom="720" w:left="840"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${rels.map((r) => `<Relationship Id="${r.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xmlEsc(r.target)}" TargetMode="External"/>`).join('\n  ')}
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="json" ContentType="application/json"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const embeddedJson = JSON.stringify(toExportJson(resume), null, 2);

  const bytes = createZip([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'word/document.xml', data: documentXml },
    { name: 'word/_rels/document.xml.rels', data: docRelsXml },
    { name: 'customXml/resumesBuiltToWin.json', data: embeddedJson }
  ]);

  return {
    bytes,
    plainText: plainLines.join('\n').trim()
  };
}
