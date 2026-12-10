import { t } from '../i18n/language.js';

const tips = [
  '木板和木桶会随洋流漂过，靠近后就能拾取。',
  '在设置里调高画面亮度，夜里更容易看清甲板。',
  '独自游玩时，打开暂停菜单会暂停世界。',
];

type LoadingAction = { label: string; run: () => void };

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string) {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

export function showLoadingScreen(initial: string) {
  const shell = element('section', 'boot-shell');
  shell.setAttribute('aria-label', t('游戏加载'));
  const title = element('h1', 'boot-title');
  title.textContent = t('浮木');
  const footer = element('div', 'boot-footer');
  const tip = element('p', 'boot-tip');
  tip.textContent = t(tips[Math.floor(Math.random() * tips.length)]!);
  const status = element('p', 'boot-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.textContent = initial;
  const detail = element('p', 'boot-detail');
  detail.hidden = true;
  const actions = element('div', 'boot-actions');
  actions.hidden = true;
  const progress = element('div', 'boot-track');
  progress.setAttribute('role', 'progressbar');
  progress.setAttribute('aria-label', t('游戏加载'));
  footer.append(tip, status, detail, actions, progress);
  shell.append(title, footer);
  document.body.append(shell);
  function setActions(choices: LoadingAction[]) {
    actions.hidden = choices.length === 0;
    actions.replaceChildren(...choices.map(({ label, run }) => {
      const button = element('button', 'boot-action');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', run);
      return button;
    }));
    actions.querySelector('button')?.focus();
  }
  return {
    phase(text: string, ...choices: LoadingAction[]) {
      status.textContent = text;
      progress.hidden = false;
      detail.hidden = true;
      setActions(choices);
    },
    prompt(text: string, caption: string, ...choices: LoadingAction[]) {
      status.textContent = text;
      detail.textContent = caption;
      progress.hidden = true;
      detail.hidden = false;
      setActions(choices);
    },
    dismiss() {
      shell.classList.add('boot-shell--fade');
      window.setTimeout(() => shell.remove(), 300);
    },
  };
}
