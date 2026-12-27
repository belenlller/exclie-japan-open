// Draws the receiver's events. Text only, never HTML.
const last = document.getElementById('last');
new EventSource(document.currentScript.dataset.feed).onmessage = ({ data }) => {
  const event = JSON.parse(data);
  for (const [system, counts] of Object.entries(event.counts)) {
    const card = document.querySelector(`[data-system="${CSS.escape(system)}"]`);
    if (!card) continue;
    card.querySelector('.n').textContent = counts.stored;
    for (const k of ['duplicate', 'set_aside']) card.querySelector(`[data-n="${k}"]`).textContent = counts[k];
  }
  if (!event.status) return;
  const line = document.createElement('li');
  line.className = event.status;
  line.textContent = `${event.system} → ${event.status === 'stored' ? event.resources.join(' + ') : event.status.replace('_', ' ') + (event.reason ? `: ${event.reason}` : '')}`;
  last.prepend(line);
  while (last.children.length > 9) last.lastChild.remove();
};
