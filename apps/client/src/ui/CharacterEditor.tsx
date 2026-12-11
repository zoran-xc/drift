import { useState } from 'react';
import {
  BOTTOM_STYLES, BROW_STYLES, DEFAULT_AVATAR_DNA, EYE_STYLES, HAIR_STYLES,
  MOUTH_STYLES, SHOE_STYLES, SKIN_TONE_SWATCHES, TOP_STYLES, sanitizeAvatarDNA,
  type AvatarDNA, type AvatarOptionMeta,
} from '@drift/shared';
import { t } from '../i18n/language.js';
import { useAvatarStore } from '../stores/avatar-store.js';
import { InventoryPortrait } from './InventoryPortrait.js';
import { DxMenuTabs } from './kit/MenuTabs.js';
import { MenuPage } from './MenuPage.js';
import './character-editor.css';

const TABS = [
  { value: 'hair', label: '头发' }, { value: 'face', label: '五官' },
  { value: 'top', label: '上衣' }, { value: 'bottom', label: '下装' }, { value: 'shoes', label: '鞋子' },
] as const;
type Tab = typeof TABS[number]['value'];
const KEY = 'drift.character-appearance-draft.v1';
const CLOTH = [
  { label: '雾白', hex: '#e7dfce' }, { label: '海蓝', hex: '#326383' }, { label: '苔绿', hex: '#4e6653' },
  { label: '砖红', hex: '#a15043' }, { label: '棕褐', hex: '#765340' }, { label: '炭黑', hex: '#253039' },
] as const;
const HAIR = [
  { label: '墨黑', hex: '#2e3545' }, { label: '栗棕', hex: '#5d3d2e' },
  { label: '浅金', hex: '#b49056' }, { label: '银灰', hex: '#a3a6a6' },
] as const;

function initialDraft(base: AvatarDNA): AvatarDNA {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = sanitizeAvatarDNA(JSON.parse(raw));
      return { ...base, face: saved.face, hair: saved.hair, outfit: { ...saved.outfit,
        bottom: saved.outfit.bottom === 'pleated_skirt' ? DEFAULT_AVATAR_DNA.outfit.bottom : saved.outfit.bottom,
      } };
    }
  } catch { /* The unsaved draft is still usable. */ }
  return sanitizeAvatarDNA(base);
}

function Options<V extends string>({ label, options, value, onChange }: {
  label: string; options: readonly AvatarOptionMeta<V>[]; value: V; onChange: (id: V) => void;
}) {
  return <fieldset className="character-options">
    <legend>{t(label)}</legend>
    <div className="character-chips">
      {options.map(option => <button type="button" className="studio-chip" aria-pressed={value === option.id}
        key={option.id} onClick={() => onChange(option.id)}>{t(option.label)}</button>)}
    </div>
  </fieldset>;
}

function Swatches({ label, options, value, onChange }: {
  label: string; options: readonly { label: string; hex: string }[]; value: string; onChange: (color: string) => void;
}) {
  return <fieldset className="character-options">
    <legend>{t(label)}</legend>
    <div className="character-swatches">
      {options.map(({ label: name, hex }) => <button type="button" className="studio-swatch"
        aria-pressed={value.toLowerCase() === hex} key={hex} aria-label={t(name)} title={t(name)}
        style={{ backgroundColor: hex }} onClick={() => onChange(hex)} />)}
    </div>
  </fieldset>;
}

export default function CharacterEditor({ onClose }: { onClose: () => void }) {
  const base = useAvatarStore((s) => s.dna);
  const [tab, setTab] = useState<Tab>('hair');
  const [draft, setDraft] = useState(() => initialDraft(base));
  const [turn, setTurn] = useState(0);
  const [saveError, setSaveError] = useState(false);
  const { hair, face, outfit } = draft;
  function change<K extends 'hair' | 'face' | 'outfit'>(section: K, values: Partial<AvatarDNA[K]>) {
    setDraft(previous => ({ ...previous, [section]: { ...previous[section], ...values } }));
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(sanitizeAvatarDNA(draft))); }
    catch { setSaveError(true); return; }
    onClose();
  }

  return <MenuPage className="character-editor" title={t('角色外观')} onBack={onClose} navigation={
    <DxMenuTabs id="character" label={t('外观类别')} value={tab} onChange={setTab}
      tabs={TABS.map(item => ({ ...item, label: t(item.label) }))} />
  }>
    <div className="character-layout">
      <div className="character-controls">
        <div role="tabpanel" id="character-panel" aria-labelledby={`character-${tab}`}>
          {tab === 'hair' && <>
            <Options label="发型" options={HAIR_STYLES} value={hair.style} onChange={style => change('hair', { style })} />
            <Swatches label="发色" options={HAIR} value={hair.color} onChange={color => change('hair', { color })} />
          </>}
          {tab === 'face' && <>
            <Options label="眼型" options={EYE_STYLES} value={face.eyeStyle} onChange={eyeStyle => change('face', { eyeStyle })} />
            <Options label="眉型" options={BROW_STYLES} value={face.browStyle} onChange={browStyle => change('face', { browStyle })} />
            <Options label="嘴型" options={MOUTH_STYLES} value={face.mouthStyle} onChange={mouthStyle => change('face', { mouthStyle })} />
            <Swatches label="肤色" options={SKIN_TONE_SWATCHES} value={face.skinTone} onChange={skinTone => change('face', { skinTone })} />
          </>}
          {tab === 'top' && <>
            <Options label="款式" options={TOP_STYLES} value={outfit.top} onChange={top => change('outfit', { top })} />
            <Swatches label="颜色" options={CLOTH} value={outfit.topColor} onChange={topColor => change('outfit', { topColor })} />
          </>}
          {tab === 'bottom' && <>
            <Options label="款式" options={BOTTOM_STYLES.filter(option => option.id !== 'pleated_skirt')}
              value={outfit.bottom} onChange={bottom => change('outfit', { bottom })} />
            <Swatches label="颜色" options={CLOTH} value={outfit.bottomColor} onChange={bottomColor => change('outfit', { bottomColor })} />
          </>}
          {tab === 'shoes' && <>
            <Options label="款式" options={SHOE_STYLES} value={outfit.shoes} onChange={shoes => change('outfit', { shoes })} />
            <Swatches label="颜色" options={CLOTH} value={outfit.shoeColor} onChange={shoeColor => change('outfit', { shoeColor })} />
          </>}
        </div>
        <div className="character-action-block">
          <p className="dx-page-muted character-draft-note">{t('仅在试衣间预览，不会改变游戏内角色。')}</p>
          <div className="character-actions">
            <button type="button" className="game-btn game-btn--ghost" onClick={() => setDraft({
              ...base, hair: DEFAULT_AVATAR_DNA.hair, face: DEFAULT_AVATAR_DNA.face, outfit: DEFAULT_AVATAR_DNA.outfit,
            })}>{t('恢复默认')}</button>
            <button type="button" className="game-btn game-btn--primary" onClick={save}>{t('保存草稿')}</button>
          </div>
          {saveError && <p role="alert">{t('无法保存外观草稿。')}</p>}
        </div>
      </div>
      <div className="character-preview" role="group" aria-label={t('角色预览')}>
        <InventoryPortrait dna={draft} framing={tab === 'hair' || tab === 'face' ? 'head' : 'full'} turn={turn}
          onTurn={delta => setTurn(previous => previous + delta)} />
        <div className="character-preview-controls">
          <button type="button" className="studio-chip" aria-label={t('向左旋转')} onClick={() => setTurn(turn - Math.PI / 4)}>‹</button>
          <button type="button" className="studio-chip" onClick={() => setTurn(0)}>{t('正面')}</button>
          <button type="button" className="studio-chip" aria-label={t('向右旋转')} onClick={() => setTurn(turn + Math.PI / 4)}>›</button>
        </div>
      </div>
    </div>
  </MenuPage>;
}
