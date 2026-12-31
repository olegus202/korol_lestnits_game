// Biology teacher quiz modal (6th floor): question, 4 answer options, result
// feedback and a Continue button. Pure DOM UI; the logic lives in BiologySystem.
const $ = (id) => document.getElementById(id);
const KEYS = ['1', '2', '3', '4'];

export class BioQuizUI {
  constructor({ onAnswer, onContinue }) {
    this.onAnswer = onAnswer;
    this.onContinue = onContinue;
    this.el = {
      modal: $('bio-modal'),
      progress: $('bio-progress'),
      question: $('bio-question'),
      options: $('bio-options'),
      feedback: $('bio-feedback'),
      continue: $('bio-continue'),
    };
    this._open = false;
    this._answered = false;
    if (this.el.continue) {
      this.el.continue.addEventListener('click', () => this.onContinue?.());
    }
    if (this.el.options) {
      this.el.options.addEventListener('click', (ev) => {
        const btn = ev.target instanceof Element ? ev.target.closest('.bio-option') : null;
        if (!btn || btn.disabled || this._answered) return;
        const idx = Number(btn.dataset.opt);
        if (Number.isInteger(idx)) this.onAnswer?.(idx);
      });
    }
  }

  isOpen() { return this._open; }

  open({ question, number, total }) {
    this._open = true;
    this._answered = false;
    const { modal, progress, question: qEl, options, feedback, continue: cont } = this.el;
    if (progress) progress.textContent = `Вопрос ${number} из ${total}`;
    if (qEl) qEl.textContent = question.q;
    if (options) {
      options.replaceChildren();
      question.options.forEach((text, i) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bio-option';
        btn.dataset.opt = String(i);
        const key = document.createElement('span');
        key.className = 'bio-option__key';
        key.textContent = KEYS[i] || String(i + 1);
        const label = document.createElement('span');
        label.className = 'bio-option__text';
        label.textContent = text;
        btn.append(key, label);
        options.appendChild(btn);
      });
    }
    if (feedback) {
      feedback.className = 'bio-feedback hidden';
      feedback.textContent = '';
    }
    if (cont) {
      cont.hidden = true;
      cont.disabled = true;
    }
    modal?.classList.remove('hidden');
  }

  showResult(result) {
    if (!this._open) return;
    this._answered = true;
    const { options, feedback, continue: cont } = this.el;
    if (options) {
      for (const btn of options.querySelectorAll('.bio-option')) {
        const i = Number(btn.dataset.opt);
        btn.disabled = true;
        if (i === result.correctIndex) btn.classList.add('is-correct');
        else if (i === result.chosen) btn.classList.add('is-wrong');
        if (i === result.chosen) btn.classList.add('is-picked');
      }
    }
    if (feedback) {
      feedback.className = `bio-feedback ${result.correct ? 'is-good' : 'is-bad'}`;
      const head = result.correct ? '✓ Верно!' : '✗ Неверно.';
      feedback.textContent = `${head} ${result.message || ''}`;
    }
    if (cont) {
      cont.hidden = false;
      cont.disabled = false;
      try { cont.focus({ preventScroll: true }); } catch { /* ignore */ }
    }
  }

  hide() {
    this._open = false;
    this._answered = false;
    this.el.modal?.classList.add('hidden');
    this.el.options?.replaceChildren();
    if (this.el.feedback) {
      this.el.feedback.className = 'bio-feedback hidden';
      this.el.feedback.textContent = '';
    }
    if (this.el.continue) {
      this.el.continue.hidden = true;
      this.el.continue.disabled = true;
    }
  }
}
