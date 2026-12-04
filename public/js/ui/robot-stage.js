const resetGreetings = new WeakMap();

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
    button.dataset.greeting = 'true';
    reply.hidden = false;
    resetTimer = setTimeout(reset, 1700);
  });
}
