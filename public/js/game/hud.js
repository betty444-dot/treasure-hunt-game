// Score, item list, loading progress and the submit button.
// Styles live in css/game-style.css.

export function createHud(container, itemNames) {
  const scoreDisplay = document.createElement('div');
  scoreDisplay.id = 'scoreDisplay';
  scoreDisplay.textContent = 'Score: 0';
  container.appendChild(scoreDisplay);

  const list = document.createElement('div');
  list.id = 'containerItems';
  const entries = new Map();
  for (const name of itemNames) {
    const entry = document.createElement('div');
    entry.className = 'item-entry';
    entry.textContent = name;
    list.appendChild(entry);
    entries.set(name, entry);
  }
  container.appendChild(list);

  const hint = document.createElement('div');
  hint.id = 'controlsHint';
  hint.textContent = window.matchMedia('(pointer: coarse)').matches
    ? 'Drag to look · tap the floor to walk · tap an item to collect it'
    : 'Drag to look · WASD or click the floor to walk · click an item to collect it';
  container.appendChild(hint);

  // Credits: a small button that opens a list of the artists (from models/credits.json).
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
        const list = document.createElement('ul');
        for (const row of rows) {
          const li = document.createElement('li');
          const link = document.createElement('a');
          link.href = row.url;
          link.target = '_blank';
          link.rel = 'noopener';
          link.textContent = row.name;
          li.append(link, ` by ${row.authors.join(', ') || 'Poly Haven'} (${row.license})`);
          list.appendChild(li);
        }
        const heading = document.createElement('p');
        heading.textContent = 'Room models and textures from Poly Haven (CC0). Rendering: three.js (MIT).';
        creditsPanel.append(heading, list);
        creditsPanel.dataset.filled = '1';
      } catch {
        creditsPanel.textContent = 'Credits could not be loaded.';
      }
    }
    creditsPanel.hidden = !creditsPanel.hidden;
  });
  container.append(creditsButton, creditsPanel);

  const progress = document.getElementById('loadingProgress');
  let score = 0;
  localStorage.setItem('gameScore', '0');

  return {
    setProgress(fraction) {
      if (progress) progress.textContent = Math.round(fraction * 100) + '%';
    },
    setLoaded() {
      document.body.classList.add('loaded');
      setTimeout(() => hint.classList.add('hidden'), 7000);
    },
    markFound(name) {
      score += 1;
      localStorage.setItem('gameScore', String(score));
      scoreDisplay.textContent = 'Score: ' + score;
      entries.get(name)?.classList.add('found');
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
