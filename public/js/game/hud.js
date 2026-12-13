// Score, item lists, loading progress, room fades and the submit button.

// rooms: [{ id, title, items: [{ key, label }] }] for every room, so the total is known before any room loads.
export function createHud(container, rooms) {
  const total = rooms.reduce((n, r) => n + r.items.length, 0);
  const found = new Map(rooms.map((r) => [r.id, new Set()]));
  let score = 0;
  let currentRoom = null;
  localStorage.setItem('gameScore', '0');
  localStorage.setItem('gameTotal', String(total));

  const scoreDisplay = document.createElement('div');
  scoreDisplay.id = 'scoreDisplay';
  container.appendChild(scoreDisplay);

  const list = document.createElement('div');
  list.id = 'containerItems';
  const entries = document.createElement('div');
  const progressLine = document.createElement('div');
  progressLine.id = 'roomProgress';
  list.append(entries, progressLine);
  container.appendChild(list);

  function renderScore() {
    scoreDisplay.textContent = `Score: ${score} / ${total}`;
  }

  function renderList() {
    entries.replaceChildren();
    const room = rooms.find((r) => r.id === currentRoom);
    if (!room) return;
    for (const item of room.items) {
      const entry = document.createElement('div');
      entry.className = 'item-entry';
      entry.dataset.key = item.key;
      entry.textContent = item.label;
      if (found.get(room.id).has(item.key)) entry.classList.add('found');
      entries.appendChild(entry);
    }
    progressLine.replaceChildren(...rooms.map((r) => {
      const span = document.createElement('span');
      span.textContent = `${r.title} ${found.get(r.id).size}/${r.items.length}`;
      if (r.id === currentRoom) span.className = 'current';
      return span;
    }));
  }
  renderScore();

  const hint = document.createElement('div');
  hint.id = 'controlsHint';
  hint.textContent = window.matchMedia('(pointer: coarse)').matches
    ? 'Drag to look · tap the floor to walk · tap an item to collect it'
    : 'Drag to look · WASD or click the floor to walk · click an item to collect it';
  container.appendChild(hint);

  const toastEl = document.createElement('div');
  toastEl.id = 'toast';
  container.appendChild(toastEl);
  let toastTimer = null;

  const creditsButton = document.createElement('button');
  creditsButton.id = 'creditsButton';
  creditsButton.textContent = 'Credits';
  const creditsPanel = document.createElement('div');
  creditsPanel.id = 'creditsPanel';
  creditsPanel.hidden = true;
  creditsButton.addEventListener('click', async () => {
    if (!creditsPanel.dataset.filled) {
      try {
        const rows = await (await fetch('models/credits.json')).json();
        const ul = document.createElement('ul');
        for (const row of rows) {
          const li = document.createElement('li');
          const link = document.createElement('a');
          link.href = row.url;
          link.target = '_blank';
          link.rel = 'noopener';
          link.textContent = row.name;
          const license = document.createElement('a');
          license.href = row.licenseUrl;
          license.target = '_blank';
          license.rel = 'noopener';
          license.textContent = row.license;
          const author = row.authorUrl ? Object.assign(document.createElement('a'), { href: row.authorUrl, target: '_blank', rel: 'noopener', textContent: row.authors[0] }) : (row.authors.join(', ') || row.source);
          li.append(link, ' by ', author, ` (${row.source}, `, license, ')');
          if (row.changes) li.append(`. Changes: ${row.changes}`);
          ul.appendChild(li);
        }
        const heading = document.createElement('p');
        heading.textContent = 'Models, textures and sky from Poly Haven, ambientCG and Sketchfab. Textiles, trees, forest and architecture are generated in code. Rendering: three.js (MIT).';
        creditsPanel.append(heading, ul);
        creditsPanel.dataset.filled = '1';
      } catch {
        creditsPanel.textContent = 'Credits could not be loaded.';
      }
    }
    creditsPanel.hidden = !creditsPanel.hidden;
  });
  container.append(creditsButton, creditsPanel);

  const progress = document.getElementById('loadingProgress');
  const startButton = document.getElementById('startButton');
  const fadeEl = document.getElementById('fade');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  return {
    get allFound() { return score >= total; },

    setProgress(fraction) {
      if (progress) progress.textContent = Math.round(fraction * 100) + '%';
    },

    // Resolves when Start is pressed.
    ready() {
      document.body.classList.add('ready');
      return new Promise((resolve) => {
        startButton.addEventListener('click', () => {
          document.body.classList.add('playing');
          setTimeout(() => hint.classList.add('hidden'), 7000);
          resolve();
        }, { once: true });
        startButton.focus();
      });
    },

    setRoom(id) {
      currentRoom = id;
      renderList();
    },

    markFound(roomId, key) {
      found.get(roomId).add(key);
      score += 1;
      localStorage.setItem('gameScore', String(score));
      renderScore();
      renderList();
    },

    async fade(on) {
      fadeEl.textContent = '';
      fadeEl.classList.toggle('on', on);
      await wait(on ? 320 : 50);
    },
    fadeProgress(fraction) {
      fadeEl.textContent = `Loading… ${Math.round(fraction * 100)}%`;
    },

    toast(text) {
      toastEl.textContent = text;
      toastEl.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
    },

    showSubmit() {
      if (document.getElementById('submitScoreButton')) return;
      const button = document.createElement('button');
      button.id = 'submitScoreButton';
      button.textContent = 'Submit Your Score';
      button.addEventListener('click', () => { window.location.href = '/score'; });
      container.appendChild(button);
    },
  };
}
