import { sanitizeUrl, displayUrl } from './state.js';
import { getOrderedSections } from './pdf-generator.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

export function renderResumePreview(container, resume) {
  container.textContent = '';
  const sheet = el('div', `resume-sheet paper-${resume.paperSize.toLowerCase()}`);

  const hasAnyContent =
    resume.basics.fullName.trim() ||
    resume.basics.email.trim() ||
    resume.basics.summary.trim() ||
    resume.skills.some((s) => s.items.length) ||
    resume.experience.length ||
    resume.projects.length ||
    resume.education.length;

  if (!hasAnyContent) {
    sheet.appendChild(el('div', 'empty-preview-msg', 'Start filling in your details on the left to see your live ATS-safe resume here.'));
    container.appendChild(sheet);
    return;
  }

  // Header
  const header = el('header', 'rs-header');
  if (resume.basics.fullName.trim()) {
    header.appendChild(el('h1', 'rs-name', resume.basics.fullName.trim()));
  }

  const contactParts = [
    resume.basics.location.trim(),
    resume.basics.phone.trim(),
    resume.basics.email.trim()
  ].filter(Boolean);

  if (contactParts.length) {
    header.appendChild(el('div', 'rs-contact', contactParts.join('  |  ')));
  }

  const validLinks = resume.basics.links.filter((l) => l.url && l.url.trim());
  if (validLinks.length) {
    const linksRow = el('div', 'rs-links');
    validLinks.forEach((l, idx) => {
      const label = (l.label || l.type || '').trim();
      const shown = displayUrl(l.url);
      const text = label && label.toLowerCase() !== 'custom' ? `${label}: ${shown}` : shown;
      const href = sanitizeUrl(l.url);
      if (href) {
        const a = el('a', 'rs-link', text);
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        linksRow.appendChild(a);
      } else {
        linksRow.appendChild(el('span', 'rs-link', text));
      }
      if (idx < validLinks.length - 1) {
        linksRow.appendChild(el('span', 'rs-sep', '  |  '));
      }
    });
    header.appendChild(linksRow);
  }
  sheet.appendChild(header);

  const addSection = (title) => {
    const sec = el('section', 'rs-section');
    sec.appendChild(el('h2', 'rs-heading', title.toUpperCase()));
    sheet.appendChild(sec);
    return sec;
  };

  const order = getOrderedSections(resume);

  for (const key of order) {
    if (key === 'summary' && resume.basics.summary.trim()) {
      const sec = addSection('Summary');
      sec.appendChild(el('p', 'rs-text', resume.basics.summary.trim()));
    }

    if (key === 'skills') {
      const filled = resume.skills.filter((s) => s.items.length > 0);
      if (filled.length) {
        const sec = addSection('Skills');
        for (const group of filled) {
          const p = el('p', 'rs-skill-line');
          if (group.category.trim()) {
            p.appendChild(el('strong', '', `${group.category.trim()}: `));
          }
          p.appendChild(document.createTextNode(group.items.join(', ')));
          sec.appendChild(p);
        }
      }
    }

    if (key === 'experience') {
      const filled = resume.experience.filter((e) => e.company.trim() || e.roles.some((r) => r.title.trim()));
      if (filled.length) {
        const sec = addSection('Experience');
        for (const exp of filled) {
          const block = el('div', 'rs-entry');
          const compHeader = [exp.company.trim(), exp.location.trim()].filter(Boolean).join(' — ');
          if (compHeader) {
            block.appendChild(el('div', 'rs-company', compHeader));
          }
          for (const role of exp.roles) {
            const roleRow = el('div', 'rs-row-split');
            roleRow.appendChild(el('span', 'rs-role-title', role.title.trim()));
            const dateStr = [role.startDate.trim(), role.present ? 'Present' : role.endDate.trim()].filter(Boolean).join(' - ');
            if (dateStr) roleRow.appendChild(el('span', 'rs-date', dateStr));
            if (role.title.trim() || dateStr) block.appendChild(roleRow);

            const bullets = role.bullets.filter((b) => b.trim());
            if (bullets.length) {
              const ul = el('ul', 'rs-bullets');
              for (const b of bullets) ul.appendChild(el('li', '', b.trim()));
              block.appendChild(ul);
            }
          }
          sec.appendChild(block);
        }
      }
    }

    if (key === 'projects') {
      const filled = resume.projects.filter((p) => p.name.trim());
      if (filled.length) {
        const sec = addSection('Projects');
        for (const p of filled) {
          const block = el('div', 'rs-entry');
          const row = el('div', 'rs-row-split');
          const left = [p.name.trim(), p.stack.trim()].filter(Boolean).join(' | ');
          row.appendChild(el('strong', 'rs-proj-title', left));
          const dateStr = [p.startDate.trim(), p.endDate.trim()].filter(Boolean).join(' - ');
          if (dateStr) row.appendChild(el('span', 'rs-date', dateStr));
          block.appendChild(row);

          if (p.url.trim()) {
            const href = sanitizeUrl(p.url);
            const shown = displayUrl(p.url);
            if (href) {
              const a = el('a', 'rs-link rs-proj-link', shown);
              a.href = href;
              a.target = '_blank';
              a.rel = 'noopener noreferrer';
              block.appendChild(a);
            } else {
              block.appendChild(el('div', 'rs-proj-link', shown));
            }
          }

          const bullets = p.bullets.filter((b) => b.trim());
          if (bullets.length) {
            const ul = el('ul', 'rs-bullets');
            for (const b of bullets) ul.appendChild(el('li', '', b.trim()));
            block.appendChild(ul);
          }
          sec.appendChild(block);
        }
      }
    }

    if (key === 'education') {
      const filled = resume.education.filter((ed) => ed.institution.trim() || ed.degree.trim());
      if (filled.length) {
        const sec = addSection('Education');
        for (const ed of filled) {
          const block = el('div', 'rs-entry');
          const row = el('div', 'rs-row-split');
          const deg = [ed.degree.trim(), ed.field.trim()].filter(Boolean).join(', ');
          row.appendChild(el('strong', '', ed.institution.trim() || deg));
          const dateStr = [ed.startDate.trim(), ed.endDate.trim()].filter(Boolean).join(' - ');
          if (dateStr) row.appendChild(el('span', 'rs-date', dateStr));
          block.appendChild(row);

          const sub = [deg, ed.location.trim(), ed.gpa.trim() ? `GPA: ${ed.gpa.trim()}` : ''].filter(Boolean).join('  |  ');
          if (sub) block.appendChild(el('div', 'rs-sub', sub));
          sec.appendChild(block);
        }
      }
    }

    if (key === 'certifications') {
      const filled = resume.certifications.filter((c) => c.name.trim());
      if (filled.length) {
        const sec = addSection('Certifications');
        for (const c of filled) {
          const row = el('div', 'rs-row-split rs-cert-row');
          const left = [c.name.trim(), c.issuer.trim(), c.credentialId.trim() ? `ID: ${c.credentialId.trim()}` : '']
            .filter(Boolean)
            .join(' — ');
          row.appendChild(el('span', '', left));
          if (c.date.trim()) row.appendChild(el('span', 'rs-date', c.date.trim()));
          sec.appendChild(row);
        }
      }
    }

    if (key === 'achievements') {
      const filled = resume.achievements.filter((a) => a.trim());
      if (filled.length) {
        const sec = addSection('Achievements');
        const ul = el('ul', 'rs-bullets');
        for (const a of filled) ul.appendChild(el('li', '', a.trim()));
        sec.appendChild(ul);
      }
    }
  }

  container.appendChild(sheet);
}
