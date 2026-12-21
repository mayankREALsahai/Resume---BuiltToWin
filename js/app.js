import { LINK_PRESETS, TAB_SYNC_KEY } from './constants.js';
import { Store, createEmptyResume, sanitizeFilename, toExportJson, uid } from './state.js';
import { generatePdf } from './pdf-generator.js';
import { generateDocx } from './docx-generator.js';
import { runAtsCheck } from './ats-checker.js';
import { matchJobDescription } from './job-matcher.js';
import { parseUploadedFile } from './resume-parser.js';
import { renderResumePreview } from './preview.js';

const store = new Store();
let activeRightTab = 'preview'; // 'preview' | 'ats-text' | 'ats-check' | 'job-match'
let isFullPreview = false;
let pendingImport = null;
let jdInputValue = '';

// DOM refs
const $ = (id) => document.getElementById(id);

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function downloadJsonBackup(resume) {
  const base = sanitizeFilename(resume);
  const jsonStr = JSON.stringify(toExportJson(resume), null, 2);
  triggerDownload(new Blob([jsonStr], { type: 'application/json' }), `${base}.resume.json`);
}

function showBanner(id, message, actionText, actionFn) {
  const el = $(id);
  if (!el) return;
  el.textContent = '';
  const span = document.createElement('span');
  span.textContent = message;
  el.appendChild(span);
  if (actionText && actionFn) {
    const btn = document.createElement('button');
    btn.className = 'btn-sm';
    btn.textContent = actionText;
    btn.addEventListener('click', actionFn);
    el.appendChild(btn);
  }
  el.classList.remove('hidden');
}

function hideBanner(id) {
  const el = $(id);
  if (el) el.classList.add('hidden');
}

// --- RENDER EDITOR FORM ---
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createField(labelText, required, inputEl) {
  const wrap = el('div', 'field');
  const label = el('label', '', labelText);
  if (required) label.appendChild(el('span', 'req-star', '*'));
  wrap.appendChild(label);
  wrap.appendChild(inputEl);
  return wrap;
}

function textInput(value, onChange, type = 'text') {
  const inp = document.createElement('input');
  inp.type = type;
  inp.value = value || '';
  inp.addEventListener('input', (e) => onChange(e.target.value));
  return inp;
}

function renderEditor() {
  const container = $('editorContainer');
  const state = store.getState();
  container.textContent = '';

  // 1. Personal Info & Links
  const basicsCard = el('section', 'card');
  basicsCard.appendChild(el('div', 'card-header')).appendChild(el('h2', 'card-title', 'Personal Info & Links'));
  const bGrid = el('div', 'form-grid');
  bGrid.appendChild(createField('Full Name', true, textInput(state.basics.fullName, (v) => store.update((s) => { s.basics.fullName = v; }))));
  bGrid.appendChild(createField('Email', true, textInput(state.basics.email, (v) => store.update((s) => { s.basics.email = v; }), 'email')));
  bGrid.appendChild(createField('Phone', true, textInput(state.basics.phone, (v) => store.update((s) => { s.basics.phone = v; }))));
  bGrid.appendChild(createField('Location (City, Country)', true, textInput(state.basics.location, (v) => store.update((s) => { s.basics.location = v; }))));
  basicsCard.appendChild(bGrid);

  // Links (key-value rows with preset selector)
  const linksWrap = el('div', '');
  linksWrap.style.marginTop = '12px';
  const linksHeader = el('div', 'sub-card-header');
  linksHeader.appendChild(el('strong', '', 'Links'));

  const addLinkGroup = el('div', 'toolbar-actions');
  const presetSelect = document.createElement('select');
  presetSelect.style.width = 'auto';
  for (const p of LINK_PRESETS) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.label;
    presetSelect.appendChild(opt);
  }
  const addLinkBtn = el('button', 'btn-sm', '+ New Link');
  addLinkBtn.addEventListener('click', () => {
    const type = presetSelect.value;
    const preset = LINK_PRESETS.find((p) => p.id === type);
    store.update((s) => {
      s.basics.links.push({
        id: uid(),
        type,
        label: type === 'custom' ? '' : preset.label,
        url: ''
      });
    }, { immediate: true });
    renderEditor();
  });
  addLinkGroup.appendChild(presetSelect);
  addLinkGroup.appendChild(addLinkBtn);
  linksHeader.appendChild(addLinkGroup);
  linksWrap.appendChild(linksHeader);

  state.basics.links.forEach((link, idx) => {
    const row = el('div', 'link-row');
    const labelInp = textInput(link.label, (v) => store.update((s) => { s.basics.links[idx].label = v; }));
    if (link.type !== 'custom') labelInp.readOnly = true;
    const urlInp = textInput(link.url, (v) => store.update((s) => { s.basics.links[idx].url = v; }), 'url');
    const delBtn = el('button', 'btn-sm btn-danger', 'Remove');
    delBtn.addEventListener('click', () => {
      store.update((s) => { s.basics.links.splice(idx, 1); }, { immediate: true });
      renderEditor();
    });
    row.appendChild(labelInp);
    row.appendChild(urlInp);
    row.appendChild(delBtn);
    linksWrap.appendChild(row);
  });
  basicsCard.appendChild(linksWrap);
  container.appendChild(basicsCard);

  // 2. Summary
  const sumCard = el('section', 'card');
  sumCard.appendChild(el('div', 'card-header')).appendChild(el('h2', 'card-title', 'Summary'));
  const sumArea = document.createElement('textarea');
  sumArea.value = state.basics.summary || '';
  sumArea.addEventListener('input', (e) => store.update((s) => { s.basics.summary = e.target.value; }));
  sumCard.appendChild(createField('Professional Summary (Optional, 2–3 lines)', false, sumArea));
  container.appendChild(sumCard);

  // 3. Skills
  const skillsCard = el('section', 'card');
  const skHead = el('div', 'card-header');
  const skTitle = el('h2', 'card-title', 'Skills');
  skTitle.appendChild(el('span', 'req-star', '*'));
  skHead.appendChild(skTitle);
  const addSkBtn = el('button', 'btn-sm', '+ Add Skill Group');
  addSkBtn.addEventListener('click', () => {
    store.update((s) => { s.skills.push({ id: uid(), category: '', items: [] }); }, { immediate: true });
    renderEditor();
  });
  skHead.appendChild(addSkBtn);
  skillsCard.appendChild(skHead);

  state.skills.forEach((group, idx) => {
    const sub = el('div', 'sub-card');
    const sh = el('div', 'sub-card-header');
    sh.appendChild(el('strong', '', `Skill Group ${idx + 1}`));
    const rm = el('button', 'btn-sm btn-danger', 'Remove');
    rm.addEventListener('click', () => {
      store.update((s) => { s.skills.splice(idx, 1); }, { immediate: true });
      renderEditor();
    });
    sh.appendChild(rm);
    sub.appendChild(sh);

    const grid = el('div', 'form-grid');
    grid.appendChild(createField('Category (e.g. Languages)', false, textInput(group.category, (v) => store.update((s) => { s.skills[idx].category = v; }))));
    grid.appendChild(createField('Skills (e.g. JavaScript, Python, SQL)', true, textInput(group.items.join(', '), (v) => {
      store.update((s) => {
        s.skills[idx].items = v.split(',').map((x) => x.trim()).filter(Boolean);
      });
    })));
    sub.appendChild(grid);
    skillsCard.appendChild(sub);
  });
  container.appendChild(skillsCard);

  // 4. Experience (with multi-title / promotions support)
  const expCard = el('section', 'card');
  const expHead = el('div', 'card-header');
  expHead.appendChild(el('h2', 'card-title', 'Experience'));
  const addExpBtn = el('button', 'btn-sm', '+ Add Company');
  addExpBtn.addEventListener('click', () => {
    store.update((s) => {
      s.experience.push({
        id: uid(),
        company: '',
        location: '',
        roles: [{ id: uid(), title: '', startDate: '', endDate: '', present: false, bullets: [''] }]
      });
    }, { immediate: true });
    renderEditor();
  });
  expHead.appendChild(addExpBtn);
  expCard.appendChild(expHead);

  state.experience.forEach((exp, eIdx) => {
    const sub = el('div', 'sub-card');
    const sh = el('div', 'sub-card-header');
    sh.appendChild(el('strong', '', `Company ${eIdx + 1}`));
    const actions = el('div', 'toolbar-actions');
    const addRoleBtn = el('button', 'btn-sm', '+ Add Role / Promotion');
    addRoleBtn.addEventListener('click', () => {
      store.update((s) => {
        s.experience[eIdx].roles.push({ id: uid(), title: '', startDate: '', endDate: '', present: false, bullets: [''] });
      }, { immediate: true });
      renderEditor();
    });
    const rmExp = el('button', 'btn-sm btn-danger', 'Remove');
    rmExp.addEventListener('click', () => {
      store.update((s) => { s.experience.splice(eIdx, 1); }, { immediate: true });
      renderEditor();
    });
    actions.appendChild(addRoleBtn);
    actions.appendChild(rmExp);
    sh.appendChild(actions);
    sub.appendChild(sh);

    const cGrid = el('div', 'form-grid');
    cGrid.appendChild(createField('Company Name', true, textInput(exp.company, (v) => store.update((s) => { s.experience[eIdx].company = v; }))));
    cGrid.appendChild(createField('Location', false, textInput(exp.location, (v) => store.update((s) => { s.experience[eIdx].location = v; }))));
    sub.appendChild(cGrid);

    exp.roles.forEach((role, rIdx) => {
      const rBox = el('div', 'sub-card');
      rBox.style.marginTop = '8px';
      const rh = el('div', 'sub-card-header');
      rh.appendChild(el('span', '', `Role ${rIdx + 1}`));
      if (exp.roles.length > 1) {
        const rmR = el('button', 'btn-sm btn-danger', 'Remove Role');
        rmR.addEventListener('click', () => {
          store.update((s) => { s.experience[eIdx].roles.splice(rIdx, 1); }, { immediate: true });
          renderEditor();
        });
        rh.appendChild(rmR);
      }
      rBox.appendChild(rh);

      const rGrid = el('div', 'form-grid');
      const titleField = createField('Job Title', true, textInput(role.title, (v) => store.update((s) => { s.experience[eIdx].roles[rIdx].title = v; })));
      titleField.classList.add('full');
      rGrid.appendChild(titleField);
      rGrid.appendChild(createField('Start Date', false, textInput(role.startDate, (v) => store.update((s) => { s.experience[eIdx].roles[rIdx].startDate = v; }))));

      const endInp = textInput(role.endDate, (v) => store.update((s) => { s.experience[eIdx].roles[rIdx].endDate = v; }));
      endInp.disabled = role.present;
      const endField = createField('End Date', false, endInp);
      const presLabel = el('label', 'checkbox-label');
      const presCb = document.createElement('input');
      presCb.type = 'checkbox';
      presCb.checked = role.present;
      presCb.addEventListener('change', (e) => {
        store.update((s) => {
          s.experience[eIdx].roles[rIdx].present = e.target.checked;
          if (e.target.checked) s.experience[eIdx].roles[rIdx].endDate = '';
        }, { immediate: true });
        renderEditor();
      });
      presLabel.appendChild(presCb);
      presLabel.appendChild(document.createTextNode('Present'));
      endField.appendChild(presLabel);
      rGrid.appendChild(endField);
      rBox.appendChild(rGrid);

      // Bullets
      const bWrap = el('div', '');
      bWrap.style.marginTop = '8px';
      const bh = el('div', 'sub-card-header');
      bh.appendChild(el('span', '', 'Impact Bullets (plain text)'));
      const addB = el('button', 'btn-sm', '+ Bullet');
      addB.addEventListener('click', () => {
        store.update((s) => { s.experience[eIdx].roles[rIdx].bullets.push(''); }, { immediate: true });
        renderEditor();
      });
      bh.appendChild(addB);
      bWrap.appendChild(bh);

      role.bullets.forEach((b, bIdx) => {
        const brow = el('div', 'bullet-row');
        brow.appendChild(textInput(b, (v) => store.update((s) => { s.experience[eIdx].roles[rIdx].bullets[bIdx] = v; })));
        const delB = el('button', 'btn-sm btn-danger', '×');
        delB.addEventListener('click', () => {
          store.update((s) => { s.experience[eIdx].roles[rIdx].bullets.splice(bIdx, 1); }, { immediate: true });
          renderEditor();
        });
        brow.appendChild(delB);
        bWrap.appendChild(brow);
      });
      rBox.appendChild(bWrap);
      sub.appendChild(rBox);
    });

    expCard.appendChild(sub);
  });
  container.appendChild(expCard);

  // 5. Projects
  const projCard = el('section', 'card');
  const pHead = el('div', 'card-header');
  pHead.appendChild(el('h2', 'card-title', 'Projects'));
  const addPBtn = el('button', 'btn-sm', '+ Add Project');
  addPBtn.addEventListener('click', () => {
    store.update((s) => {
      s.projects.push({ id: uid(), name: '', stack: '', url: '', startDate: '', endDate: '', bullets: [''] });
    }, { immediate: true });
    renderEditor();
  });
  pHead.appendChild(addPBtn);
  projCard.appendChild(pHead);

  state.projects.forEach((proj, pIdx) => {
    const sub = el('div', 'sub-card');
    const sh = el('div', 'sub-card-header');
    sh.appendChild(el('strong', '', `Project ${pIdx + 1}`));
    const rmP = el('button', 'btn-sm btn-danger', 'Remove');
    rmP.addEventListener('click', () => {
      store.update((s) => { s.projects.splice(pIdx, 1); }, { immediate: true });
      renderEditor();
    });
    sh.appendChild(rmP);
    sub.appendChild(sh);

    const grid = el('div', 'form-grid');
    grid.appendChild(createField('Project Name', true, textInput(proj.name, (v) => store.update((s) => { s.projects[pIdx].name = v; }))));
    grid.appendChild(createField('Tech Stack', false, textInput(proj.stack, (v) => store.update((s) => { s.projects[pIdx].stack = v; }))));
    const urlF = createField('Project URL', false, textInput(proj.url, (v) => store.update((s) => { s.projects[pIdx].url = v; }), 'url'));
    urlF.classList.add('full');
    grid.appendChild(urlF);
    grid.appendChild(createField('Start Date', false, textInput(proj.startDate, (v) => store.update((s) => { s.projects[pIdx].startDate = v; }))));
    grid.appendChild(createField('End Date', false, textInput(proj.endDate, (v) => store.update((s) => { s.projects[pIdx].endDate = v; }))));
    sub.appendChild(grid);

    const bWrap = el('div', '');
    bWrap.style.marginTop = '8px';
    const bh = el('div', 'sub-card-header');
    bh.appendChild(el('span', '', 'Bullets'));
    const addB = el('button', 'btn-sm', '+ Bullet');
    addB.addEventListener('click', () => {
      store.update((s) => { s.projects[pIdx].bullets.push(''); }, { immediate: true });
      renderEditor();
    });
    bh.appendChild(addB);
    bWrap.appendChild(bh);

    proj.bullets.forEach((b, bIdx) => {
      const brow = el('div', 'bullet-row');
      brow.appendChild(textInput(b, (v) => store.update((s) => { s.projects[pIdx].bullets[bIdx] = v; })));
      const delB = el('button', 'btn-sm btn-danger', '×');
      delB.addEventListener('click', () => {
        store.update((s) => { s.projects[pIdx].bullets.splice(bIdx, 1); }, { immediate: true });
        renderEditor();
      });
      brow.appendChild(delB);
      bWrap.appendChild(brow);
    });
    sub.appendChild(bWrap);
    projCard.appendChild(sub);
  });
  container.appendChild(projCard);

  // 6. Education
  const eduCard = el('section', 'card');
  const edHead = el('div', 'card-header');
  const edTitle = el('h2', 'card-title', 'Education');
  edTitle.appendChild(el('span', 'req-star', '*'));
  edHead.appendChild(edTitle);
  const addEdBtn = el('button', 'btn-sm', '+ Add Education');
  addEdBtn.addEventListener('click', () => {
    store.update((s) => {
      s.education.push({ id: uid(), institution: '', degree: '', field: '', location: '', startDate: '', endDate: '', gpa: '' });
    }, { immediate: true });
    renderEditor();
  });
  edHead.appendChild(addEdBtn);
  eduCard.appendChild(edHead);

  state.education.forEach((ed, idx) => {
    const sub = el('div', 'sub-card');
    const sh = el('div', 'sub-card-header');
    sh.appendChild(el('strong', '', `Education ${idx + 1}`));
    const rm = el('button', 'btn-sm btn-danger', 'Remove');
    rm.addEventListener('click', () => {
      store.update((s) => { s.education.splice(idx, 1); }, { immediate: true });
      renderEditor();
    });
    sh.appendChild(rm);
    sub.appendChild(sh);

    const grid = el('div', 'form-grid');
    grid.appendChild(createField('Institution', true, textInput(ed.institution, (v) => store.update((s) => { s.education[idx].institution = v; }))));
    grid.appendChild(createField('Degree', true, textInput(ed.degree, (v) => store.update((s) => { s.education[idx].degree = v; }))));
    grid.appendChild(createField('Field / Major', false, textInput(ed.field, (v) => store.update((s) => { s.education[idx].field = v; }))));
    grid.appendChild(createField('Location', false, textInput(ed.location, (v) => store.update((s) => { s.education[idx].location = v; }))));
    grid.appendChild(createField('Start Date', false, textInput(ed.startDate, (v) => store.update((s) => { s.education[idx].startDate = v; }))));
    grid.appendChild(createField('Graduation / End Date', false, textInput(ed.endDate, (v) => store.update((s) => { s.education[idx].endDate = v; }))));
    grid.appendChild(createField('GPA / CGPA (Optional)', false, textInput(ed.gpa, (v) => store.update((s) => { s.education[idx].gpa = v; }))));
    sub.appendChild(grid);
    eduCard.appendChild(sub);
  });
  container.appendChild(eduCard);

  // 7. Certifications
  const certCard = el('section', 'card');
  const cHead = el('div', 'card-header');
  cHead.appendChild(el('h2', 'card-title', 'Certifications'));
  const addCBtn = el('button', 'btn-sm', '+ Add Certification');
  addCBtn.addEventListener('click', () => {
    store.update((s) => {
      s.certifications.push({ id: uid(), name: '', issuer: '', date: '', credentialId: '', url: '' });
    }, { immediate: true });
    renderEditor();
  });
  cHead.appendChild(addCBtn);
  certCard.appendChild(cHead);

  state.certifications.forEach((c, idx) => {
    const sub = el('div', 'sub-card');
    const sh = el('div', 'sub-card-header');
    sh.appendChild(el('strong', '', `Certification ${idx + 1}`));
    const rm = el('button', 'btn-sm btn-danger', 'Remove');
    rm.addEventListener('click', () => {
      store.update((s) => { s.certifications.splice(idx, 1); }, { immediate: true });
      renderEditor();
    });
    sh.appendChild(rm);
    sub.appendChild(sh);

    const grid = el('div', 'form-grid');
    grid.appendChild(createField('Certification Name', true, textInput(c.name, (v) => store.update((s) => { s.certifications[idx].name = v; }))));
    grid.appendChild(createField('Issuer', false, textInput(c.issuer, (v) => store.update((s) => { s.certifications[idx].issuer = v; }))));
    grid.appendChild(createField('Date', false, textInput(c.date, (v) => store.update((s) => { s.certifications[idx].date = v; }))));
    grid.appendChild(createField('Credential ID (Optional)', false, textInput(c.credentialId, (v) => store.update((s) => { s.certifications[idx].credentialId = v; }))));
    const urlF = createField('Credential URL (Optional)', false, textInput(c.url, (v) => store.update((s) => { s.certifications[idx].url = v; }), 'url'));
    urlF.classList.add('full');
    grid.appendChild(urlF);
    sub.appendChild(grid);
    certCard.appendChild(sub);
  });
  container.appendChild(certCard);

  // 8. Achievements
  const achCard = el('section', 'card');
  const aHead = el('div', 'card-header');
  aHead.appendChild(el('h2', 'card-title', 'Achievements & Awards'));
  const addABtn = el('button', 'btn-sm', '+ Add Achievement');
  addABtn.addEventListener('click', () => {
    store.update((s) => { s.achievements.push(''); }, { immediate: true });
    renderEditor();
  });
  aHead.appendChild(addABtn);
  achCard.appendChild(aHead);

  state.achievements.forEach((a, idx) => {
    const brow = el('div', 'bullet-row');
    brow.appendChild(textInput(a, (v) => store.update((s) => { s.achievements[idx] = v; })));
    const del = el('button', 'btn-sm btn-danger', '×');
    del.addEventListener('click', () => {
      store.update((s) => { s.achievements.splice(idx, 1); }, { immediate: true });
      renderEditor();
    });
    brow.appendChild(del);
    achCard.appendChild(brow);
  });
  container.appendChild(achCard);
}

// --- RENDER RIGHT PANE ---
function renderRightPane() {
  const state = store.getState();
  const content = $('rightPaneContent');
  content.textContent = '';

  // Compute PDF page count & plain text
  const pdfInfo = generatePdf(state);
  const badge = $('pageCountBadge');
  badge.textContent = pdfInfo.pageCount > 1
    ? `${pdfInfo.pageCount} pages (warning: >1 page)`
    : `${pdfInfo.pageCount} page`;
  badge.className = pdfInfo.pageCount > 1 ? 'page-badge warn' : 'page-badge';

  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === activeRightTab);
  });

  if (activeRightTab === 'preview') {
    const wrap = el('div', 'preview-container');
    renderResumePreview(wrap, state);
    content.appendChild(wrap);
  } else if (activeRightTab === 'ats-text') {
    const box = el('div', 'ats-text-box', pdfInfo.plainText || 'No text yet.');
    content.appendChild(box);
  } else if (activeRightTab === 'ats-check') {
    const result = runAtsCheck(state);
    const panel = el('div', 'tool-panel');
    const header = el('div', 'score-header');
    header.appendChild(el('h3', '', 'ATS Compliance Check'));
    header.appendChild(el('div', 'score-pill', `${result.score} / 100`));
    panel.appendChild(header);

    const note = el('p', '', 'Rule-based audit with transparent point deductions and real PDF parse-back verification.');
    note.style.color = 'var(--text-muted)';
    note.style.fontSize = '12.5px';
    panel.appendChild(note);

    for (const iss of result.issues) {
      const item = el('div', `issue-item issue-${iss.severity}`);
      const pts = iss.pointsLost > 0 ? ` (-${iss.pointsLost} pts)` : '';
      item.appendChild(el('strong', '', `${iss.rule}${pts}`));
      item.appendChild(el('div', '', iss.detail));
      panel.appendChild(item);
    }
    content.appendChild(panel);
  } else if (activeRightTab === 'job-match') {
    const panel = el('div', 'tool-panel');
    panel.appendChild(el('h3', '', 'Job Description Matcher'));
    const info = el('p', '', 'Paste a job description below to see matched and missing keywords.');
    info.style.color = 'var(--text-muted)';
    info.style.fontSize = '12.5px';
    panel.appendChild(info);

    const ta = document.createElement('textarea');
    ta.style.minHeight = '120px';
    ta.value = jdInputValue;
    const resultsWrap = el('div', '');
    resultsWrap.style.marginTop = '12px';

    const renderMatchResults = () => {
      resultsWrap.textContent = '';
      const res = matchJobDescription(store.getState(), jdInputValue);
      if (!jdInputValue.trim()) return;
      if (res.totalFound === 0) {
        resultsWrap.appendChild(el('p', '', 'No recognized skills found in this job description.'));
        return;
      }
      resultsWrap.appendChild(el('strong', '', `Keyword Match: ${res.matchPercent}% (${res.matched.length} of ${res.totalFound} skills matched)`));

      if (res.missing.length) {
        const missHead = el('div', '', 'Missing Keywords (add only if you genuinely have them):');
        missHead.style.marginTop = '10px';
        missHead.style.fontSize = '13px';
        resultsWrap.appendChild(missHead);
        const chips = el('div', 'kw-chips');
        for (const m of res.missing) {
          chips.appendChild(el('span', 'chip chip-miss', `${m.skill} (${m.importance} · ${m.category})`));
        }
        resultsWrap.appendChild(chips);
      }

      if (res.matched.length) {
        const matchHead = el('div', '', 'Matched Keywords:');
        matchHead.style.marginTop = '12px';
        matchHead.style.fontSize = '13px';
        resultsWrap.appendChild(matchHead);
        const chips = el('div', 'kw-chips');
        for (const m of res.matched) {
          chips.appendChild(el('span', 'chip chip-match', m.skill));
        }
        resultsWrap.appendChild(chips);
      }
    };

    ta.addEventListener('input', (e) => {
      jdInputValue = e.target.value;
      renderMatchResults();
    });
    panel.appendChild(ta);
    panel.appendChild(resultsWrap);
    renderMatchResults();
    content.appendChild(panel);
  }
}

function syncToolbar() {
  const state = store.getState();
  const nameInp = $('projectNameInput');
  if (document.activeElement !== nameInp) {
    nameInp.value = state.projectName || '';
  }
  $('paperSizeSelect').value = state.paperSize;
  $('undoBtn').disabled = !store.canUndo();
  $('redoBtn').disabled = !store.canRedo();
}

// --- IMPORT REVIEW MODAL ---
function openImportModal(parsed) {
  pendingImport = parsed;
  const body = $('importModalBody');
  body.textContent = '';

  body.appendChild(el('p', '', `Detected format: ${parsed.sourceType}`));
  if (parsed.warnings.length) {
    for (const w of parsed.warnings) {
      const box = el('div', 'issue-item issue-warn', w);
      body.appendChild(box);
    }
  }
  if (parsed.uncertainFields.length) {
    body.appendChild(el('p', '', `Uncertain fields to double-check after import: ${parsed.uncertainFields.join(', ')}`));
  }

  const summary = el('div', 'sub-card');
  summary.appendChild(el('div', '', `Name: ${parsed.resume.basics.fullName || '(empty)'}`));
  summary.appendChild(el('div', '', `Email: ${parsed.resume.basics.email || '(empty)'}`));
  summary.appendChild(el('div', '', `Phone: ${parsed.resume.basics.phone || '(empty)'}`));
  summary.appendChild(el('div', '', `Skill groups: ${parsed.resume.skills.length} · Experience: ${parsed.resume.experience.length} · Education: ${parsed.resume.education.length}`));
  body.appendChild(summary);

  $('importModal').classList.remove('hidden');
}

// --- INIT ---
function init() {
  // Global error handler — never lose user data
  window.addEventListener('error', () => {
    showBanner('errorBanner', 'An unexpected error occurred, but your resume data is safe.', 'Download JSON Backup', () => {
      downloadJsonBackup(store.getState());
    });
  });

  // Multi-tab warning
  window.addEventListener('storage', (e) => {
    if (e.key === TAB_SYNC_KEY) {
      showBanner('tabBanner', 'Another tab of resumesBuiltToWin is open. Editing in two tabs at once may overwrite changes.', 'Dismiss', () => hideBanner('tabBanner'));
    }
  });
  try {
    localStorage.setItem(TAB_SYNC_KEY, String(Date.now()));
  } catch { /* ignore */ }

  // Save on tab hide
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') store.saveNow();
  });

  // Keyboard shortcuts for Undo/Redo
  document.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (!mod) return;
    if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
      if (document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
        e.preventDefault();
        if (store.undo()) renderEditor();
      }
    } else if ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y') {
      if (document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
        e.preventDefault();
        if (store.redo()) renderEditor();
      }
    }
  });

  // Store subscription
  store.subscribe((_, meta) => {
    syncToolbar();
    renderRightPane();
    if (meta.type === 'saved') {
      $('saveStatus').textContent = 'Saved just now';
      hideBanner('storageBanner');
    } else if (meta.type === 'storage-error') {
      $('saveStatus').textContent = 'Autosave failed';
      showBanner('storageBanner', 'Browser storage is full or blocked. Download a JSON backup to keep your work safe.', 'Download JSON', () => downloadJsonBackup(store.getState()));
    } else if (meta.type === 'undo' || meta.type === 'redo' || meta.type === 'replace') {
      renderEditor();
    }
  });

  // Toolbar events
  $('projectNameInput').addEventListener('input', (e) => {
    store.update((s) => { s.projectName = e.target.value; });
  });

  $('paperSizeSelect').addEventListener('change', (e) => {
    store.update((s) => { s.paperSize = e.target.value; }, { immediate: true });
  });

  $('toggleLayoutBtn').addEventListener('click', () => {
    isFullPreview = !isFullPreview;
    $('workspace').classList.toggle('full-preview', isFullPreview);
    $('toggleLayoutBtn').textContent = isFullPreview ? 'Split View' : 'Full Preview';
  });

  $('undoBtn').addEventListener('click', () => store.undo());
  $('redoBtn').addEventListener('click', () => store.redo());

  $('newBtn').addEventListener('click', () => {
    $('newModal').classList.remove('hidden');
  });
  $('newDownloadFirstBtn').addEventListener('click', () => downloadJsonBackup(store.getState()));
  $('newConfirmBtn').addEventListener('click', () => {
    store.replaceState(createEmptyResume(), { clearHistory: false });
    $('newModal').classList.add('hidden');
  });
  $('newCancelBtn').addEventListener('click', () => $('newModal').classList.add('hidden'));

  $('clearAllBtn').addEventListener('click', () => {
    if (window.confirm('Clear all resume data and undo history? This cannot be undone.')) {
      store.replaceState(createEmptyResume(), { clearHistory: true });
    }
  });

  // Upload existing
  $('uploadBtn').addEventListener('click', () => $('uploadInput').click());
  $('uploadInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await parseUploadedFile(file);
      if (parsed.mode === 'exact') {
        store.replaceState(parsed.resume, { clearHistory: false });
      } else {
        openImportModal(parsed);
      }
    } catch (err) {
      window.alert(err.message || 'Failed to read uploaded file.');
    }
  });

  $('importConfirmBtn').addEventListener('click', () => {
    if (pendingImport) {
      store.replaceState(pendingImport.resume, { clearHistory: false });
      pendingImport = null;
    }
    $('importModal').classList.add('hidden');
  });
  $('importCancelBtn').addEventListener('click', () => {
    pendingImport = null;
    $('importModal').classList.add('hidden');
  });

  // Downloads: PDF + JSON, Word + JSON
  $('downloadPdfBtn').addEventListener('click', () => {
    const state = store.getState();
    const base = sanitizeFilename(state);
    const pdf = generatePdf(state);
    triggerDownload(new Blob([pdf.bytes], { type: 'application/pdf' }), `${base}.pdf`);
    setTimeout(() => downloadJsonBackup(state), 250);
  });

  $('downloadWordBtn').addEventListener('click', () => {
    const state = store.getState();
    const base = sanitizeFilename(state);
    const docx = generateDocx(state);
    triggerDownload(
      new Blob([docx.bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
      `${base}.docx`
    );
    setTimeout(() => downloadJsonBackup(state), 250);
  });

  // Right pane tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeRightTab = btn.dataset.tab;
      renderRightPane();
    });
  });

  // Initial render
  syncToolbar();
  renderEditor();
  renderRightPane();

  // Register PWA Service Worker with update banner
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            showBanner('updateBanner', 'A new version of resumesBuiltToWin is available.', 'Refresh Now', () => {
              newWorker.postMessage({ type: 'SKIP_WAITING' });
              window.location.reload();
            });
          }
        });
      });
    }).catch(() => { /* ignore on file:// */ });
  }
}

init();
