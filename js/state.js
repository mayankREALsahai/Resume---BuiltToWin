import { SCHEMA_VERSION, STORAGE_KEY, MAX_UNDO_STEPS } from './constants.js';

export function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export function createEmptyResume() {
  return {
    schemaVersion: SCHEMA_VERSION,
    projectName: 'Untitled Resume',
    paperSize: 'A4',
    basics: {
      fullName: '',
      email: '',
      phone: '',
      location: '',
      summary: '',
      links: [] // { id, type: 'linkedin'|'github'|'leetcode'|'custom', label, url }
    },
    skills: [], // { id, category, items: string[] }
    experience: [], // { id, company, location, roles: [{ id, title, startDate, endDate, present, bullets: string[] }] }
    projects: [], // { id, name, stack, url, startDate, endDate, bullets: string[] }
    education: [], // { id, institution, degree, field, location, startDate, endDate, gpa }
    certifications: [], // { id, name, issuer, date, credentialId, url }
    achievements: [] // string[]
  };
}

export function sanitizeUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^(https?:\/\/|mailto:)/i.test(trimmed)) return trimmed;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+/i.test(trimmed)) return 'https://' + trimmed;
  return '';
}

export function displayUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');
}

export function sanitizeFilename(resume) {
  const proj = (resume.projectName || '').trim();
  const name = (resume.basics?.fullName || '').trim();
  let base = '';
  if (proj && proj.toLowerCase() !== 'untitled resume') {
    base = proj;
  } else if (name) {
    base = `${name}_Resume`;
  } else {
    base = 'resumesBuiltToWin_Resume';
  }
  return base.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'Resume';
}

export function normalizeResumeData(raw) {
  const base = createEmptyResume();
  if (!raw || typeof raw !== 'object') return base;

  // Support standard JSON Resume format if imported externally
  if (raw.basics && !raw.schemaVersion && (raw.work || raw.basics.name)) {
    return fromJsonResume(raw);
  }

  const out = structuredClone(base);
  out.schemaVersion = SCHEMA_VERSION;
  out.projectName = typeof raw.projectName === 'string' && raw.projectName.trim() ? raw.projectName : base.projectName;
  out.paperSize = raw.paperSize === 'LETTER' ? 'LETTER' : 'A4';

  if (raw.basics && typeof raw.basics === 'object') {
    out.basics.fullName = String(raw.basics.fullName || '');
    out.basics.email = String(raw.basics.email || '');
    out.basics.phone = String(raw.basics.phone || '');
    out.basics.location = String(raw.basics.location || '');
    out.basics.summary = String(raw.basics.summary || '');
    if (Array.isArray(raw.basics.links)) {
      out.basics.links = raw.basics.links
        .filter((l) => l && typeof l === 'object')
        .map((l) => ({
          id: l.id || uid(),
          type: ['linkedin', 'github', 'leetcode', 'custom'].includes(l.type) ? l.type : 'custom',
          label: String(l.label || ''),
          url: String(l.url || '')
        }));
    }
  }

  if (Array.isArray(raw.skills)) {
    out.skills = raw.skills
      .filter((s) => s && typeof s === 'object')
      .map((s) => ({
        id: s.id || uid(),
        category: String(s.category || ''),
        items: Array.isArray(s.items) ? s.items.map((x) => String(x).trim()).filter(Boolean) : []
      }));
  }

  if (Array.isArray(raw.experience)) {
    out.experience = raw.experience
      .filter((e) => e && typeof e === 'object')
      .map((e) => {
        const roles = Array.isArray(e.roles) && e.roles.length
          ? e.roles.map((r) => ({
              id: r.id || uid(),
              title: String(r.title || ''),
              startDate: String(r.startDate || ''),
              endDate: String(r.endDate || ''),
              present: Boolean(r.present),
              bullets: Array.isArray(r.bullets) ? r.bullets.map((b) => String(b)) : []
            }))
          : [{
              id: uid(),
              title: String(e.title || ''),
              startDate: String(e.startDate || ''),
              endDate: String(e.endDate || ''),
              present: Boolean(e.present),
              bullets: Array.isArray(e.bullets) ? e.bullets.map((b) => String(b)) : []
            }];
        return {
          id: e.id || uid(),
          company: String(e.company || ''),
          location: String(e.location || ''),
          roles
        };
      });
  }

  if (Array.isArray(raw.projects)) {
    out.projects = raw.projects
      .filter((p) => p && typeof p === 'object')
      .map((p) => ({
        id: p.id || uid(),
        name: String(p.name || ''),
        stack: String(p.stack || ''),
        url: String(p.url || ''),
        startDate: String(p.startDate || ''),
        endDate: String(p.endDate || ''),
        bullets: Array.isArray(p.bullets) ? p.bullets.map((b) => String(b)) : []
      }));
  }

  if (Array.isArray(raw.education)) {
    out.education = raw.education
      .filter((ed) => ed && typeof ed === 'object')
      .map((ed) => ({
        id: ed.id || uid(),
        institution: String(ed.institution || ''),
        degree: String(ed.degree || ''),
        field: String(ed.field || ''),
        location: String(ed.location || ''),
        startDate: String(ed.startDate || ''),
        endDate: String(ed.endDate || ''),
        gpa: String(ed.gpa || '')
      }));
  }

  if (Array.isArray(raw.certifications)) {
    out.certifications = raw.certifications
      .filter((c) => c && typeof c === 'object')
      .map((c) => ({
        id: c.id || uid(),
        name: String(c.name || ''),
        issuer: String(c.issuer || ''),
        date: String(c.date || ''),
        credentialId: String(c.credentialId || ''),
        url: String(c.url || '')
      }));
  }

  if (Array.isArray(raw.achievements)) {
    out.achievements = raw.achievements.map((a) => String(a));
  }

  return out;
}

// Convert to standard JSON Resume + resumesBuiltToWin extension so it's JSON Resume compatible
export function toExportJson(resume) {
  return {
    $schema: 'https://raw.githubusercontent.com/jsonresume/resume-schema/v1.0.0/schema.json',
    meta: {
      generator: 'resumesBuiltToWin',
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString()
    },
    basics: {
      name: resume.basics.fullName,
      email: resume.basics.email,
      phone: resume.basics.phone,
      location: { city: resume.basics.location },
      summary: resume.basics.summary,
      profiles: resume.basics.links.map((l) => ({
        network: l.label || l.type,
        url: l.url
      }))
    },
    work: resume.experience.flatMap((exp) =>
      exp.roles.map((role) => ({
        name: exp.company,
        location: exp.location,
        position: role.title,
        startDate: role.startDate,
        endDate: role.present ? 'Present' : role.endDate,
        highlights: role.bullets.filter((b) => b.trim())
      }))
    ),
    projects: resume.projects.map((p) => ({
      name: p.name,
      keywords: p.stack ? p.stack.split(',').map((s) => s.trim()).filter(Boolean) : [],
      url: p.url,
      startDate: p.startDate,
      endDate: p.endDate,
      highlights: p.bullets.filter((b) => b.trim())
    })),
    education: resume.education.map((ed) => ({
      institution: ed.institution,
      studyType: ed.degree,
      area: ed.field,
      startDate: ed.startDate,
      endDate: ed.endDate,
      score: ed.gpa
    })),
    certificates: resume.certifications.map((c) => ({
      name: c.name,
      issuer: c.issuer,
      date: c.date,
      url: c.url
    })),
    skills: resume.skills.map((s) => ({
      name: s.category,
      keywords: s.items
    })),
    awards: resume.achievements.filter((a) => a.trim()).map((a) => ({ title: a })),
    x_resumesBuiltToWin: resume
  };
}

export function fromJsonResume(raw) {
  if (raw.x_resumesBuiltToWin) {
    return normalizeResumeData(raw.x_resumesBuiltToWin);
  }
  const out = createEmptyResume();
  if (raw.basics) {
    out.basics.fullName = String(raw.basics.name || '');
    out.basics.email = String(raw.basics.email || '');
    out.basics.phone = String(raw.basics.phone || '');
    out.basics.location =
      typeof raw.basics.location === 'string'
        ? raw.basics.location
        : [raw.basics.location?.city, raw.basics.location?.region, raw.basics.location?.countryCode]
            .filter(Boolean)
            .join(', ');
    out.basics.summary = String(raw.basics.summary || '');
    if (Array.isArray(raw.basics.profiles)) {
      out.basics.links = raw.basics.profiles.map((p) => {
        const net = String(p.network || '').toLowerCase();
        const type = ['linkedin', 'github', 'leetcode'].includes(net) ? net : 'custom';
        return {
          id: uid(),
          type,
          label: String(p.network || 'Link'),
          url: String(p.url || '')
        };
      });
    }
  }
  if (Array.isArray(raw.skills)) {
    out.skills = raw.skills.map((s) => ({
      id: uid(),
      category: String(s.name || 'Skills'),
      items: Array.isArray(s.keywords) ? s.keywords.map(String) : []
    }));
  }
  if (Array.isArray(raw.work)) {
    out.experience = raw.work.map((w) => ({
      id: uid(),
      company: String(w.name || w.company || ''),
      location: String(w.location || ''),
      roles: [{
        id: uid(),
        title: String(w.position || ''),
        startDate: String(w.startDate || ''),
        endDate: w.endDate === 'Present' ? '' : String(w.endDate || ''),
        present: String(w.endDate || '').toLowerCase() === 'present',
        bullets: Array.isArray(w.highlights) ? w.highlights.map(String) : []
      }]
    }));
  }
  if (Array.isArray(raw.projects)) {
    out.projects = raw.projects.map((p) => ({
      id: uid(),
      name: String(p.name || ''),
      stack: Array.isArray(p.keywords) ? p.keywords.join(', ') : '',
      url: String(p.url || ''),
      startDate: String(p.startDate || ''),
      endDate: String(p.endDate || ''),
      bullets: Array.isArray(p.highlights) ? p.highlights.map(String) : []
    }));
  }
  if (Array.isArray(raw.education)) {
    out.education = raw.education.map((ed) => ({
      id: uid(),
      institution: String(ed.institution || ''),
      degree: String(ed.studyType || ''),
      field: String(ed.area || ''),
      location: '',
      startDate: String(ed.startDate || ''),
      endDate: String(ed.endDate || ''),
      gpa: String(ed.score || '')
    }));
  }
  if (Array.isArray(raw.certificates)) {
    out.certifications = raw.certificates.map((c) => ({
      id: uid(),
      name: String(c.name || ''),
      issuer: String(c.issuer || ''),
      date: String(c.date || ''),
      credentialId: '',
      url: String(c.url || '')
    }));
  }
  if (Array.isArray(raw.awards)) {
    out.achievements = raw.awards.map((a) => String(a.title || a.summary || '')).filter(Boolean);
  }
  return out;
}

export class Store {
  constructor() {
    this.state = this.loadFromStorage();
    this.past = [];
    this.future = [];
    this.listeners = new Set();
    this.saveTimer = null;
    this.historyTimer = null;
    this.pendingSnapshot = null;
    this.storageError = false;
  }

  loadFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createEmptyResume();
      return normalizeResumeData(JSON.parse(raw));
    } catch {
      return createEmptyResume();
    }
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(meta = {}) {
    for (const fn of this.listeners) {
      try {
        fn(this.state, meta);
      } catch (err) {
        console.error('Store listener error:', err);
      }
    }
  }

  getState() {
    return this.state;
  }

  canUndo() {
    return this.past.length > 0;
  }

  canRedo() {
    return this.future.length > 0;
  }

  // Update state with debounced undo grouping for typing, or immediate snapshot for structural actions
  update(mutator, { immediate = false } = {}) {
    if (!this.pendingSnapshot) {
      this.pendingSnapshot = structuredClone(this.state);
    }
    const next = structuredClone(this.state);
    mutator(next);
    this.state = next;

    if (immediate) {
      this.commitHistory();
    } else {
      clearTimeout(this.historyTimer);
      this.historyTimer = setTimeout(() => this.commitHistory(), 600);
    }

    this.scheduleSave();
    this.emit({ type: 'update' });
  }

  commitHistory() {
    clearTimeout(this.historyTimer);
    if (!this.pendingSnapshot) return;
    this.past.push(this.pendingSnapshot);
    if (this.past.length > MAX_UNDO_STEPS) {
      this.past.shift();
    }
    this.future = [];
    this.pendingSnapshot = null;
    this.emit({ type: 'history' });
  }

  replaceState(nextState, { clearHistory = false } = {}) {
    if (clearHistory) {
      this.past = [];
      this.future = [];
      this.pendingSnapshot = null;
    } else {
      this.commitHistory();
      this.past.push(structuredClone(this.state));
      if (this.past.length > MAX_UNDO_STEPS) this.past.shift();
      this.future = [];
    }
    this.state = normalizeResumeData(nextState);
    this.saveNow();
    this.emit({ type: 'replace' });
  }

  undo() {
    this.commitHistory();
    if (!this.past.length) return false;
    this.future.push(structuredClone(this.state));
    this.state = this.past.pop();
    this.saveNow();
    this.emit({ type: 'undo' });
    return true;
  }

  redo() {
    if (!this.future.length) return false;
    this.past.push(structuredClone(this.state));
    this.state = this.future.pop();
    this.saveNow();
    this.emit({ type: 'redo' });
    return true;
  }

  scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), 400);
  }

  saveNow() {
    clearTimeout(this.saveTimer);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      this.storageError = false;
      this.emit({ type: 'saved', timestamp: new Date() });
    } catch {
      this.storageError = true;
      this.emit({ type: 'storage-error' });
    }
  }
}
