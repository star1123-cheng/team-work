import { getRobotGreetings } from './robot-catalog.js';

const resetGreetings = new WeakMap();
const lastGreeting = new Map();

export function clearRobotGreetings(view) {
  for (const button of view.querySelectorAll('.robot-touch')) resetGreetings.get(button)?.();
}

for (const button of document.querySelectorAll('.robot-touch')) {
  const reply = button.parentElement.querySelector('.robot-reply');
  let resetTimer;

  function reset() {
    clearTimeout(resetTimer);
    delete button.dataset.greeting;
    reply.hidden = true;
  }
  resetGreetings.set(button, reset);

  button.addEventListener('click', () => {
    reset();
    const id = button.querySelector('.robot').dataset.robotId ?? 'classic';
    const choices = getRobotGreetings(id).filter((line) => line !== lastGreeting.get(id));
    const line = choices[Math.floor(Math.random() * choices.length)];
    lastGreeting.set(id, line);
    reply.textContent = line;
    button.dataset.greeting = 'true';
    reply.hidden = false;
    resetTimer = setTimeout(reset, 2400);
  });
}
