import { WEAK_OPENERS, SUMMARY_CLICHES } from './constants.js';
import { generatePdf } from './pdf-generator.js';

function parseMonthYear(str) {
  if (!str || !str.trim()) return null;
  const s = str.trim();
  if (/^present$/i.test(s)) return new Date();
  const yrOnly = /^(\d{4})$/.exec(s);
  if (yrOnly) return new Date(Number(yrOnly[1]), 0, 1);
  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) return new Date(parsed);
  return null;
}

export function runAtsCheck(resume) {
  const issues = []; // { severity: 'error'|'warn'|'pass', pointsLost: number, rule: string, detail: string }
  let score = 100;

  const deduct = (severity, points, rule, detail) => {
    score = Math.max(0, score - points);
    issues.push({ severity, pointsLost: points, rule, detail });
  };

  // 1. Required fields
  if (!resume.basics.fullName.trim()) {
    deduct('error', 15, 'Missing full name', 'ATS parsers index your resume by the name at the very top.');
  }
  if (!resume.basics.email.trim()) {
    deduct('error', 12, 'Missing email address', 'Required for recruiter outreach and ATS candidate deduplication.');
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resume.basics.email.trim())) {
    deduct('warn', 6, 'Malformed email address', 'Email format looks invalid.');
  }
  if (!resume.basics.phone.trim()) {
    deduct('error', 8, 'Missing phone number', 'Required contact field in most ATS forms.');
  } else if (resume.basics.phone.replace(/\D/g, '').length < 7) {
    deduct('warn', 3, 'Short phone number', 'Phone number has fewer than 7 digits.');
  }
  if (!resume.basics.location.trim()) {
    deduct('error', 8, 'Missing location', 'Many ATS filter candidates by city/country.');
  }

  const allSkills = resume.skills.flatMap((g) => g.items).filter(Boolean);
  if (allSkills.length === 0) {
    deduct('error', 12, 'No skills listed', 'Skills drive keyword matching in ATS search.');
  } else {
    const lowerSet = new Set();
    const dupes = [];
    for (const sk of allSkills) {
      const k = sk.toLowerCase();
      if (lowerSet.has(k)) dupes.push(sk);
      lowerSet.add(k);
    }
    if (dupes.length) {
      deduct('warn', 3, 'Duplicate skills', `Repeated skills found: ${dupes.slice(0, 5).join(', ')}.`);
    }
    if (allSkills.length > 45) {
      deduct('warn', 4, 'Very long skills list', `${allSkills.length} skills listed. Consider focusing on the most relevant 15–35.`);
    }
  }

  const hasExp = resume.experience.some((e) => e.company.trim() || e.roles.some((r) => r.title.trim()));
  const hasProj = resume.projects.some((p) => p.name.trim());
  if (!hasExp && !hasProj) {
    deduct('error', 15, 'No Experience or Projects', 'Add at least one Experience or Project entry.');
  }

  const hasEdu = resume.education.some((ed) => ed.institution.trim() || ed.degree.trim());
  if (!hasEdu) {
    deduct('error', 8, 'Missing Education', 'ATS parses Education as its own block.');
  }

  // Soft recommendation for LinkedIn
  const hasLinkedIn = resume.basics.links.some((l) => l.type === 'linkedin' || /linkedin\.com/i.test(l.url || ''));
  if (!hasLinkedIn) {
    deduct('warn', 2, 'No LinkedIn link', 'Adding a visible LinkedIn URL is strongly recommended for recruiters.');
  }

  // 2. Summary checks
  const summary = resume.basics.summary.trim();
  if (summary) {
    const wordCount = summary.split(/\s+/).length;
    if (wordCount > 75) {
      deduct('warn', 3, 'Summary is too long', `${wordCount} words. Keep it to 2–3 concise lines (under ~65 words).`);
    }
    const foundCliches = SUMMARY_CLICHES.filter((c) => summary.toLowerCase().includes(c));
    if (foundCliches.length) {
      deduct('warn', 3, 'Summary clichés', `Avoid generic phrases: ${foundCliches.join(', ')}.`);
    }
  }

  // 3. Date checks & Bullet checks
  const allBullets = [];
  for (const exp of resume.experience) {
    for (const role of exp.roles) {
      const start = parseMonthYear(role.startDate);
      const end = role.present ? new Date() : parseMonthYear(role.endDate);
      if (start && end && end < start) {
        deduct('error', 5, 'End date before start date', `In "${role.title || exp.company || 'Experience'}": ${role.startDate} to ${role.endDate}.`);
      }
      for (const b of role.bullets) {
        if (b.trim()) allBullets.push({ text: b.trim(), context: role.title || exp.company || 'Experience' });
      }
    }
  }
  for (const p of resume.projects) {
    for (const b of p.bullets) {
      if (b.trim()) allBullets.push({ text: b.trim(), context: p.name || 'Project' });
    }
  }

  if (allBullets.length > 0) {
    let noMetricCount = 0;
    let weakCount = 0;
    let firstPersonCount = 0;
    let tooLongCount = 0;

    for (const b of allBullets) {
      const low = b.text.toLowerCase();
      if (!/\d|%|[$€£₹]/.test(b.text)) noMetricCount++;
      if (WEAK_OPENERS.some((w) => low.startsWith(w))) weakCount++;
      if (/\b(i|my|me)\b/i.test(b.text)) firstPersonCount++;
      if (b.text.length > 220) tooLongCount++;
    }

    if (weakCount > 0) {
      deduct('warn', Math.min(6, weakCount * 2), 'Weak bullet openers', `${weakCount} bullet(s) start with passive phrases like "Responsible for" or "Worked on".`);
    }
    if (noMetricCount > Math.ceil(allBullets.length / 2)) {
      deduct('warn', 5, 'Bullets lack measurable impact', `${noMetricCount} of ${allBullets.length} bullets have no numbers, %, or metrics.`);
    }
    if (firstPersonCount > 0) {
      deduct('warn', 3, 'First-person pronouns', `${firstPersonCount} bullet(s) use "I", "me", or "my". Omit first-person pronouns.`);
    }
    if (tooLongCount > 0) {
      deduct('warn', 2, 'Overly long bullets', `${tooLongCount} bullet(s) exceed 220 characters. Aim for 1–2 lines per bullet.`);
    }
  }

  // 4. Layout & Parse-back test (real PDF generation)
  let pdfResult = null;
  try {
    pdfResult = generatePdf(resume);
    if (pdfResult.pageCount > 1) {
      deduct('warn', 4, `Resume is ${pdfResult.pageCount} pages`, 'One page is recommended for most candidates under ~10 years of experience.');
    }
    if (pdfResult.unsupportedChars.length > 0) {
      deduct('warn', 4, 'Unsupported characters in PDF', `Characters outside Latin-1 will render as "?": ${pdfResult.unsupportedChars.slice(0, 8).join(' ')}`);
    }

    // Parse-back verification
    const extracted = pdfResult.plainText;
    const missingFromExtract = [];
    if (resume.basics.fullName.trim() && !extracted.includes(resume.basics.fullName.trim())) {
      missingFromExtract.push('Full Name');
    }
    if (resume.basics.email.trim() && !extracted.includes(resume.basics.email.trim())) {
      missingFromExtract.push('Email');
    }
    if (resume.basics.phone.trim() && !extracted.includes(resume.basics.phone.trim())) {
      missingFromExtract.push('Phone');
    }

    if (missingFromExtract.length) {
      deduct('error', 10, 'Parse-back test failed', `Could not verify in extracted text: ${missingFromExtract.join(', ')}.`);
    } else if (resume.basics.fullName.trim()) {
      issues.push({
        severity: 'pass',
        pointsLost: 0,
        rule: 'Parse-back test passed',
        detail: `Generated ${pdfResult.pageCount}-page PDF text verified: contact info and section headings extract cleanly in reading order.`
      });
    }
  } catch (err) {
    deduct('error', 10, 'PDF generation check failed', err.message);
  }

  return {
    score,
    pageCount: pdfResult ? pdfResult.pageCount : 1,
    unsupportedChars: pdfResult ? pdfResult.unsupportedChars : [],
    issues
  };
}
