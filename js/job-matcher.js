import { SKILLS_DICTIONARY } from './skills-dict.js';

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildResumeCorpus(resume) {
  const parts = [
    resume.basics.summary,
    ...resume.skills.flatMap((g) => [g.category, ...g.items]),
    ...resume.experience.flatMap((e) => [
      e.company,
      ...e.roles.flatMap((r) => [r.title, ...r.bullets])
    ]),
    ...resume.projects.flatMap((p) => [p.name, p.stack, ...p.bullets]),
    ...resume.education.flatMap((ed) => [ed.degree, ed.field, ed.institution]),
    ...resume.certifications.flatMap((c) => [c.name, c.issuer]),
    ...resume.achievements
  ];
  return parts.filter(Boolean).join(' \n ').toLowerCase();
}

function countAliasOccurrences(text, alias) {
  // Handle special symbols like c++, c#, .net, ci/cd
  const escaped = escapeRegex(alias.toLowerCase());
  const prefix = /^[a-z0-9]/i.test(alias) ? '(?<![a-z0-9])' : '';
  const suffix = /[a-z0-9]$/i.test(alias) ? '(?![a-z0-9])' : '';
  try {
    const re = new RegExp(`${prefix}${escaped}${suffix}`, 'gi');
    const m = text.match(re);
    return m ? m.length : 0;
  } catch {
    return text.includes(alias.toLowerCase()) ? 1 : 0;
  }
}

export function matchJobDescription(resume, jdText) {
  if (!jdText || !jdText.trim()) {
    return { matched: [], missing: [], matchPercent: 0, totalFound: 0 };
  }

  const jdLower = jdText.toLowerCase();
  const resumeCorpus = buildResumeCorpus(resume);

  // Split JD into required vs preferred sections heuristically
  const prefSplit = jdLower.split(/\b(nice to have|preferred qualifications|bonus|plus if you have|good to have)\b/i);
  const requiredPart = prefSplit[0] || jdLower;
  const preferredPart = prefSplit.slice(1).join(' ');

  const matched = [];
  const missing = [];

  for (const entry of SKILLS_DICTIONARY) {
    let reqCount = 0;
    let prefCount = 0;

    for (const alias of entry.aliases) {
      reqCount += countAliasOccurrences(requiredPart, alias);
      if (preferredPart) {
        prefCount += countAliasOccurrences(preferredPart, alias);
      }
    }

    const totalJdCount = reqCount + prefCount;
    if (totalJdCount === 0) continue;

    let inResume = false;
    for (const alias of entry.aliases) {
      if (countAliasOccurrences(resumeCorpus, alias) > 0) {
        inResume = true;
        break;
      }
    }

    const importance = reqCount > 0 ? 'Required' : 'Preferred';
    const weight = reqCount * 3 + prefCount;

    const item = {
      skill: entry.canonical,
      category: entry.category,
      importance,
      mentions: totalJdCount,
      weight
    };

    if (inResume) {
      matched.push(item);
    } else {
      missing.push(item);
    }
  }

  matched.sort((a, b) => b.weight - a.weight);
  missing.sort((a, b) => b.weight - a.weight);

  const totalFound = matched.length + missing.length;
  const matchPercent = totalFound > 0 ? Math.round((matched.length / totalFound) * 100) : 0;

  return { matched, missing, matchPercent, totalFound };
}
