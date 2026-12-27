'use strict';

const STORAGE_KEY = 'studyPlanner.items.v1';
const $ = (selector) => document.querySelector(selector);

const form = $('#item-form');
const list = $('#list');
const dialog = $('#confirm');
const inputs = { title: $('#title'), subject: $('#subject'), due: $('#due') };
const filterButtons = [...document.querySelectorAll('[data-filter]')];

let items = load();
let filter = 'all';
let editingId = null;
let deletingId = null;
let entering = new Set(items.map((item) => item.id)); // cards to animate in

/* ---------- storage ---------- */

function warn(message) {
  const box = $('#storage-warning');
  box.textContent = message;
  box.hidden = false;
}

function isValidItem(item) {
  return Boolean(item) && typeof item.id === 'string' && typeof item.title === 'string'
    && typeof item.subject === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.due)
    && typeof item.completed === 'boolean';
}

function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return [];
    const data = JSON.parse(raw);
    if (Array.isArray(data) && data.every(isValidItem)) return data;
    throw new Error('Unexpected data shape');
  } catch {
    // Keep a copy of unreadable data so that the next save does not destroy it.
    try { if (raw !== null) localStorage.setItem(`${STORAGE_KEY}.backup`, raw); } catch { /* storage unavailable */ }
    warn('Saved items could not be read, so the planner started empty.');
    return [];
  }
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    warn('This browser is blocking or out of storage. Changes will be lost on refresh.');
  }
}

/* ---------- dates ---------- */

function todayString() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function formatDate(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/* ---------- rendering ---------- */

const matches = (item) => filter === 'all' || (filter === 'completed') === item.completed;

function renderItem(item) {
  const node = $('#item-template').content.firstElementChild.cloneNode(true);
  const field = (name) => node.querySelector(`[data-field="${name}"]`);
  const action = (name) => node.querySelector(`[data-action="${name}"]`);
  node.dataset.id = item.id;
  node.classList.toggle('is-done', item.completed);
  if (entering.has(item.id)) node.classList.add('enter');

  field('title').textContent = item.title;
  field('title').classList.toggle('line-through', item.completed);
  field('subject').textContent = item.subject || 'No subject';
  field('due').dateTime = item.due;
  field('due').textContent = `Due ${formatDate(item.due)}`;

  const today = todayString();
  const [label, colours] = item.completed ? ['Completed', 'bg-emerald-300 text-emerald-950']
    : item.due < today ? ['Overdue', 'bg-rose-300 text-rose-950']
    : item.due === today ? ['Due today', 'bg-amber-300 text-amber-950']
    : ['Pending', 'bg-cyan-300 text-cyan-950'];
  field('state').textContent = label;
  field('state').classList.add(...colours.split(' '));

  action('toggle').checked = item.completed;
  action('toggle').setAttribute('aria-label', `Completed: ${item.title}`);
  action('edit').setAttribute('aria-label', `Edit ${item.title}`);
  action('delete').setAttribute('aria-label', `Delete ${item.title}`);
  return node;
}

function render() {
  const completed = items.filter((item) => item.completed).length;
  const counts = { all: items.length, pending: items.length - completed, completed };

  for (const button of filterButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
    button.querySelector('[data-count]').textContent = counts[button.dataset.filter];
  }
  $('#summary').textContent = items.length
    ? `${counts.pending} pending, ${completed} completed`
    : 'Plan what to study and when it is due.';

  const visible = items.filter(matches).sort((a, b) => a.due.localeCompare(b.due));
  list.replaceChildren(...visible.map(renderItem));
  entering.clear(); // only new or newly filtered cards animate
  $('#progress').style.width = `${items.length ? (completed / items.length) * 100 : 0}%`;

  $('#empty').hidden = visible.length > 0;
  if (!visible.length) {
    const [title, text, button] = !items.length
      ? ['No study items yet', 'Add a title and due date to start your plan.', 'Add your first item']
      : filter === 'pending'
        ? ['Nothing pending', 'Every item is complete.', 'Show all items']
        : ['Nothing completed yet', 'Tick an item when you finish it.', 'Show all items'];
    $('#empty-title').textContent = title;
    $('#empty-text').textContent = text;
    $('#empty-action').textContent = button;
  }
}

// A short burst of neon sparks when an item is completed (decoration only).
function celebrate(origin) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const { left, top, width, height } = origin.getBoundingClientRect();
  const colours = ['#22d3ee', '#f0abfc', '#a3e635', '#fde047'];
  for (let i = 0; i < 16; i += 1) {
    const spark = document.createElement('span');
    const angle = (i / 16) * Math.PI * 2;
    spark.className = 'spark';
    spark.setAttribute('aria-hidden', 'true');
    spark.style.left = `${left + width / 2}px`;
    spark.style.top = `${top + height / 2}px`;
    spark.style.background = colours[i % colours.length];
    spark.style.setProperty('--x', `${Math.cos(angle) * 60}px`);
    spark.style.setProperty('--y', `${Math.sin(angle) * 60}px`);
    spark.addEventListener('animationend', () => spark.remove());
    document.body.append(spark);
  }
}

function announce(message) {
  $('#status').textContent = message;
}

// Re-rendering replaces the list, so put keyboard focus somewhere sensible.
function focusItem(id, action, fallbackIndex = 0) {
  const rows = [...list.children];
  const row = rows.find((li) => li.dataset.id === id) || rows[Math.min(fallbackIndex, rows.length - 1)];
  if (row) row.querySelector(`[data-action="${action}"]`).focus();
  else if (!$('#empty').hidden) $('#empty-action').focus();
}

const rowIndex = (id) => Math.max(0, [...list.children].findIndex((li) => li.dataset.id === id));

/* ---------- form ---------- */

function setError(name, message) {
  const input = inputs[name];
  const error = $(`#${name}-error`);
  error.textContent = message;
  error.hidden = !message;
  if (message) {
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', error.id);
  } else {
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
  }
}

function validate() {
  setError('title', inputs.title.value.trim() ? '' : 'Enter a title.');
  setError('due', inputs.due.value && inputs.due.validity.valid ? '' : 'Choose a complete, valid due date.');
  const invalid = form.querySelector('[aria-invalid="true"]');
  invalid?.focus();
  return !invalid;
}

function resetForm() {
  editingId = null;
  form.reset();
  setError('title', '');
  setError('due', '');
  $('#form-heading').textContent = 'Add a study item';
  $('#submit').textContent = 'Add item';
  $('#cancel-edit').hidden = true;
}

function startEdit(item) {
  resetForm();
  editingId = item.id;
  for (const [name, input] of Object.entries(inputs)) input.value = item[name];
  $('#form-heading').textContent = 'Edit study item';
  $('#submit').textContent = 'Save changes';
  $('#cancel-edit').hidden = false;
  inputs.title.focus();
  announce(`Editing ${item.title}. Press Escape to cancel.`);
}

function cancelEdit() {
  const id = editingId;
  resetForm();
  focusItem(id, 'edit');
  announce('Edit cancelled.');
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!validate()) return;

  const values = {
    title: inputs.title.value.trim(),
    subject: inputs.subject.value.trim(),
    due: inputs.due.value,
  };
  const existing = items.find((item) => item.id === editingId);

  if (existing) {
    Object.assign(existing, values);
    save();
    resetForm();
    render();
    focusItem(existing.id, 'edit');
    announce(`Saved ${values.title}.`);
  } else {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    items.push({ id, ...values, completed: false });
    entering.add(id);
    if (filter === 'completed') filter = 'all'; // make sure the new item is visible
    save();
    resetForm();
    render();
    inputs.title.focus();
    announce(`Added ${values.title}.`);
  }
});

form.addEventListener('input', (event) => {
  const { name } = event.target;
  if (event.target.getAttribute('aria-invalid') && event.target.value.trim()) setError(name, '');
});

form.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && editingId) {
    event.preventDefault();
    cancelEdit();
  }
});

$('#cancel-edit').addEventListener('click', cancelEdit);

/* ---------- list, filters, dialog ---------- */

list.addEventListener('change', (event) => {
  if (event.target.dataset.action !== 'toggle') return;
  const { id } = event.target.closest('li').dataset;
  const item = items.find((entry) => entry.id === id);
  const index = rowIndex(id);
  item.completed = event.target.checked;
  if (item.completed) celebrate(event.target);
  save();
  render();
  focusItem(id, 'toggle', index);
  announce(`${item.title} marked ${item.completed ? 'complete' : 'incomplete'}.`);
});

list.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const item = items.find((entry) => entry.id === button.closest('li').dataset.id);
  if (button.dataset.action === 'edit') {
    startEdit(item);
  } else {
    deletingId = item.id;
    $('#confirm-text').textContent = `“${item.title}” will be permanently removed.`;
    dialog.showModal();
  }
});

function closeDialog() {
  const id = deletingId;
  deletingId = null;
  dialog.close();
  focusItem(id, 'delete');
}

$('#confirm-cancel').addEventListener('click', closeDialog);
dialog.addEventListener('cancel', (event) => { // Escape key
  event.preventDefault();
  closeDialog();
});

$('#confirm-delete').addEventListener('click', () => {
  const index = rowIndex(deletingId);
  const item = items.find((entry) => entry.id === deletingId);
  items = items.filter((entry) => entry.id !== deletingId);
  if (editingId === deletingId) resetForm();
  deletingId = null;
  dialog.close();
  save();
  render();
  focusItem(null, 'delete', index);
  if (item) announce(`Deleted ${item.title}.`);
});

for (const button of filterButtons) {
  button.addEventListener('click', () => {
    filter = button.dataset.filter;
    entering = new Set(items.map((item) => item.id));
    render();
    announce(`Showing ${filter} items.`);
  });
}

$('#empty-action').addEventListener('click', () => {
  if (!items.length) {
    inputs.title.focus();
    return;
  }
  filter = 'all';
  render();
  filterButtons[0].focus();
});

// Keep two open tabs from overwriting each other's changes.
window.addEventListener('storage', (event) => {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  items = load();
  if (editingId && !items.some((item) => item.id === editingId)) resetForm();
  if (dialog.open && !items.some((item) => item.id === deletingId)) dialog.close();
  render();
});

render();
