/** 开发预览：用真实组件 + 假数据渲染 HUD / 主界面 / 暂停页。支持 ?view=hud|title|pause&chat */
import { createRoot } from 'react-dom/client';
import { DEFAULT_KEY_BINDINGS, type ChatBroadcastPayload, type InventorySlot } from '@drift/shared';
import { useAppStore } from '../src/stores/app-store.js';
import { PauseMenu } from '../src/ui/PauseMenu.js';
import { TitleMenu } from '../src/ui/TitleMenu.js';
import { ChatFeed } from '../src/ui/hud/ChatFeed.js';
import { Hotbar } from '../src/ui/hud/Hotbar.js';
import { KeyCap } from '../src/ui/hud/KeyCap.js';
import '../src/styles/game-ui.css';
import '../src/styles/ui-v2.css';
import '../src/styles/hud.css';
import '../src/styles/menus.css';

const inventory: (InventorySlot | null)[] = [
  { itemId: 'plank', count: 12 },
  { itemId: 'plastic', count: 4 },
  { itemId: 'palm_leaf', count: 7 },
  { itemId: 'foundation_block', count: 1 },
  null,
  { itemId: 'crate_block', count: 2 },
  null,
  null,
  null,
];

const now = Date.now();
const chat: ChatBroadcastPayload[] = [
  { id: '1', userId: 'u2', username: '阿澄', text: '左舷那块板子快漏了', timestamp: now - 2000 },
  { id: '2', userId: 'u1', username: 'zoran', text: '收到，我去捞点木头', timestamp: now - 500 },
];

// 写入预览态假数据供 TitleMenu / PauseMenu 直接读取
useAppStore.setState({
  token: 'preview',
  user: { id: 'u1', username: 'zoran' },
  worlds: [
    {
      id: 'w1',
      name: '静海漂流',
      worldSeed: 482910,
      schemaVersion: 1,
      updatedAt: now - 1800_000,
      createdAt: now - 86400_000,
      snapshot: {} as never,
    },
  ],
  roomMeta: {
    roomCode: 'K7Q2MX',
    worldName: '静海漂流',
    worldSeed: 482910,
    hostUserId: 'u1',
  },
  isHost: true,
  lastSavedAt: now - 120_000,
  players: [
    { sessionId: 's1', userId: 'u1', username: 'zoran', isHost: true },
    { sessionId: 's2', userId: 'u2', username: '阿澄', isHost: false },
  ],
});

const params = new URLSearchParams(location.search);
const view = params.get('view') ?? 'hud';
const thirst = Number(params.get('thirst') ?? 0.18);

function Preview() {
  if (view === 'title') {
    return <TitleMenu />;
  }
  return (
    <div className={`hud${view === 'pause' ? ' is-dimmed' : ''}`}>
      <div className="hud-vignette" />
      {view === 'hud' && <div className="hud-reticle is-focus" />}
      {view === 'hud' && (
        <div className="hud-prompt">
          <KeyCap code={DEFAULT_KEY_BINDINGS.interact} />
          <span className="hud-prompt-verb">拾取</span>
          <span className="hud-prompt-name">塑料</span>
          <span className="hud-prompt-count">×3</span>
        </div>
      )}
      {view === 'hud' && (
        <ChatFeed messages={chat} open={params.has('chat')} onClose={() => undefined} />
      )}
      <Hotbar
        inventory={inventory}
        selected={0}
        keyBindings={DEFAULT_KEY_BINDINGS}
        onSelect={() => undefined}
        vitals={{ health: 0.82, thirst, hunger: 0.64 }}
      />
      {view === 'pause' && <PauseMenu />}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Preview />);
