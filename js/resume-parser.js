import { MAX_UPLOAD_BYTES, MAX_PDF_PAGES, EMBED_MARKER_START, EMBED_MARKER_END } from './constants.js';
import { createEmptyResume, normalizeResumeData, uid } from './state.js';
import { readZip } from './zip.js';

const decoder = new TextDecoder('utf-8', { fatal: false });
const latin1 = new TextDecoder('latin1');

function detectFileType(bytes) {
  if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return 'pdf'; // %PDF
  }
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return 'docx'; // PK\x03\x04
  }
  const trimmed = decoder.decode(bytes.subarray(0, 64)).trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return 'json';
  }
  return 'unknown';
}

function tryExtractEmbeddedPdfJson(rawText) {
  const startIdx = rawText.indexOf(EMBED_MARKER_START);
  if (startIdx === -1) return null;
  const afterStart = startIdx + EMBED_MARKER_START.length;
  const endIdx = rawText.indexOf(EMBED_MARKER_END, afterStart);
  if (endIdx === -1) return null;
  try {
    const b64 = rawText.slice(afterStart, endIdx).trim();
    const jsonStr = decodeURIComponent(escape(atob(b64)));
    return normalizeResumeData(JSON.parse(jsonStr));
  } catch {
    return null;
  }
}

async function inflatePdfStream(bytes) {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const ds = new DecompressionStream('deflate');
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return latin1.decode(buf);
  } catch {
    return null;
  }
}

function extractPdfOperatorsText(streamText) {
  const out = [];
  // Match (text) Tj and [(text) -10 (text)] TJ
  const re = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj|\[((?:[^[\]]|\([^()]*\))*)\]\s*TJ/g;
  let m;
  while ((m = re.exec(streamText)) !== null) {
    if (m[1] !== undefined) {
      out.push(m[1].replace(/\\([()\\])/g, '$1'));
    } else if (m[2] !== undefined) {
      const inner = m[2].match(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g) || [];
      out.push(inner.map((s) => s.slice(1, -1).replace(/\\([()\\])/g, '$1')).join(''));
    }
  }
  return out.join('\n');
}

async function extractTextFromPdf(bytes) {
  const raw = latin1.decode(bytes);

  if (/\/Encrypt\b/.test(raw)) {
    throw new Error('This PDF is password-protected or encrypted and cannot be read.');
  }

  const pageMatches = raw.match(/\/Type\s*\/Page\b/g) || [];
  if (pageMatches.length > MAX_PDF_PAGES) {
    throw new Error(`This PDF has ${pageMatches.length} pages (max ${MAX_PDF_PAGES} allowed for resumes).`);
  }

  const embedded = tryExtractEmbeddedPdfJson(raw);
  if (embedded) {
    return { mode: 'exact', resume: embedded };
  }

  const chunks = [];
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m;
  while ((m = streamRe.exec(raw)) !== null) {
    const content = m[1];
    // Try direct text operators first
    if (content.includes('Tj') || content.includes('TJ')) {
      const t = extractPdfOperatorsText(content);
      if (t.trim()) chunks.push(t);
    } else {
      // Try zlib inflate for FlateDecode streams
      const streamBytes = new Uint8Array(content.length);
      for (let i = 0; i < content.length; i++) streamBytes[i] = content.charCodeAt(i) & 0xff;
      const inflated = await inflatePdfStream(streamBytes);
      if (inflated && (inflated.includes('Tj') || inflated.includes('TJ'))) {
        const t = extractPdfOperatorsText(inflated);
        if (t.trim()) chunks.push(t);
      }
    }
  }

  const fullText = chunks.join('\n').trim();
  if (!fullText || fullText.length < 20) {
    throw new Error('No selectable text found in this PDF. It appears to be scanned or image-only (OCR is not supported).');
  }

  return { mode: 'heuristic', text: fullText };
}

async function extractTextFromDocx(arrayBuffer) {
  const files = await readZip(arrayBuffer);

  // Check for our embedded lossless JSON first
  if (files.has('customXml/resumesBuiltToWin.json')) {
    try {
      const jsonStr = decoder.decode(files.get('customXml/resumesBuiltToWin.json'));
      return { mode: 'exact', resume: normalizeResumeData(JSON.parse(jsonStr)) };
    } catch {
      // fall through to heuristic XML parse
    }
  }

  if (!files.has('word/document.xml')) {
    throw new Error('Invalid DOCX file: missing word/document.xml.');
  }

  const xmlStr = decoder.decode(files.get('word/document.xml'));
  const doc = new DOMParser().parseFromString(xmlStr, 'application/xml');
  const paragraphs = Array.from(doc.getElementsByTagName('w:p'));
  const lines = paragraphs
    .map((p) => Array.from(p.getElementsByTagName('w:t')).map((t) => t.textContent).join(''))
    .map((l) => l.trim())
    .filter(Boolean);

  if (!lines.length) {
    throw new Error('No readable text found in this DOCX file.');
  }

  return { mode: 'heuristic', text: lines.join('\n') };
}

function heuristicParseText(text) {
  const resume = createEmptyResume();
  const warnings = [];
  const uncertainFields = [];

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  // 1. Contact info via regex
  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  if (emailMatch) resume.basics.email = emailMatch[0];
  else uncertainFields.push('Email');

  const phoneMatch = text.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)?\d{3}[\s.-]?\d{4}/);
  if (phoneMatch) resume.basics.phone = phoneMatch[0].trim();
  else uncertainFields.push('Phone');

  // Links
  const urlMatches = text.match(/(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com\/in\/[^\s|,]+|github\.com\/[^\s|,]+|leetcode\.com\/[^\s|,]+)/gi) || [];
  const seenUrls = new Set();
  for (const u of urlMatches) {
    const key = u.toLowerCase();
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    let type = 'custom';
    let label = 'Link';
    if (key.includes('linkedin.com')) { type = 'linkedin'; label = 'LinkedIn'; }
    else if (key.includes('github.com')) { type = 'github'; label = 'GitHub'; }
    else if (key.includes('leetcode.com')) { type = 'leetcode'; label = 'LeetCode'; }
    resume.basics.links.push({ id: uid(), type, label, url: u });
  }

  // Name: usually first non-contact line
  const firstLine = lines.find((l) => !l.includes('@') && !/http|linkedin|github/i.test(l) && l.length < 60);
  if (firstLine) {
    resume.basics.fullName = firstLine;
    resume.projectName = `${firstLine} Resume`;
  } else {
    uncertainFields.push('Full Name');
  }

  // 2. Section splitting
  const sectionMap = {
    summary: /^(summary|professional summary|profile|about me|objective)$/i,
    skills: /^(skills|technical skills|core competencies|technologies)$/i,
    experience: /^(experience|work experience|employment|professional experience)$/i,
    projects: /^(projects|personal projects|key projects)$/i,
    education: /^(education|academic background)$/i,
    certifications: /^(certifications|certificates|licenses)$/i,
    achievements: /^(achievements|awards|honors)$/i
  };

  const buckets = { summary: [], skills: [], experience: [], projects: [], education: [], certifications: [], achievements: [] };
  let currentSec = null;

  for (const line of lines) {
    const cleaned = line.replace(/[:\-_]+$/, '').trim();
    let matchedSec = null;
    for (const [sec, re] of Object.entries(sectionMap)) {
      if (re.test(cleaned)) {
        matchedSec = sec;
        break;
      }
    }
    if (matchedSec) {
      currentSec = matchedSec;
      continue;
    }
    if (currentSec) {
      buckets[currentSec].push(line);
    }
  }

  if (buckets.summary.length) {
    resume.basics.summary = buckets.summary.join(' ');
  }

  if (buckets.skills.length) {
    for (const line of buckets.skills) {
      const colonIdx = line.indexOf(':');
      if (colonIdx > 0 && colonIdx < 30) {
        const cat = line.slice(0, colonIdx).trim();
        const items = line.slice(colonIdx + 1).split(/[,|•]/).map((s) => s.trim()).filter(Boolean);
        if (items.length) resume.skills.push({ id: uid(), category: cat, items });
      } else {
        const items = line.split(/[,|•]/).map((s) => s.trim()).filter(Boolean);
        if (items.length) resume.skills.push({ id: uid(), category: 'Skills', items });
      }
    }
  } else {
    uncertainFields.push('Skills');
  }

  if (buckets.experience.length) {
    const bullets = [];
    let company = '';
    for (const line of buckets.experience) {
      if (/^[-•*]/.test(line)) {
        bullets.push(line.replace(/^[-•*]\s*/, ''));
      } else if (!company) {
        company = line;
      } else {
        bullets.push(line);
      }
    }
    resume.experience.push({
      id: uid(),
      company: company || 'Imported Experience',
      location: '',
      roles: [{ id: uid(), title: '', startDate: '', endDate: '', present: false, bullets }]
    });
    uncertainFields.push('Experience roles & dates');
  }

  if (buckets.projects.length) {
    resume.projects.push({
      id: uid(),
      name: buckets.projects[0] || 'Imported Project',
      stack: '',
      url: '',
      startDate: '',
      endDate: '',
      bullets: buckets.projects.slice(1).map((l) => l.replace(/^[-•*]\s*/, ''))
    });
    uncertainFields.push('Projects');
  }

  if (buckets.education.length) {
    resume.education.push({
      id: uid(),
      institution: buckets.education[0] || '',
      degree: buckets.education[1] || '',
      field: '',
      location: '',
      startDate: '',
      endDate: '',
      gpa: ''
    });
    uncertainFields.push('Education dates');
  }

  if (buckets.certifications.length) {
    for (const line of buckets.certifications) {
      resume.certifications.push({ id: uid(), name: line.replace(/^[-•*]\s*/, ''), issuer: '', date: '', credentialId: '', url: '' });
    }
  }

  if (buckets.achievements.length) {
    resume.achievements = buckets.achievements.map((l) => l.replace(/^[-•*]\s*/, ''));
  }

  warnings.push('Heuristic import completed. Please review all fields below before applying.');

  return { mode: 'heuristic', resume, warnings, uncertainFields };
}

export async function parseUploadedFile(file) {
  if (!file) throw new Error('No file selected.');
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(`This file is too large to be a resume (${(file.size / 1024 / 1024).toFixed(1)} MB). Max allowed is ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`);
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const type = detectFileType(bytes);

  if (type !== 'json') {
    throw new Error('Please upload the .resume.json file that was downloaded along with your resume.');
  }

  try {
    const parsed = JSON.parse(decoder.decode(bytes));
    return {
      mode: 'exact',
      sourceType: 'JSON',
      resume: normalizeResumeData(parsed),
      warnings: [],
      uncertainFields: []
    };
  } catch {
    throw new Error('Invalid JSON file. Please upload the .resume.json file that was downloaded along with your resume.');
  }
}
