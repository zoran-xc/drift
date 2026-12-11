import { useId, useState } from 'react';
import {
  ACCOUNT_CHARACTER_HEIGHT_METERS, ACCOUNT_CHARACTER_PROPORTIONS, DEFAULT_AVATAR_DNA,
  sanitizeAccountCharacter,
  type AccountCharacterProportion, type AvatarDNA, type AvatarGender,
} from '@drift/shared';
import { t } from '../i18n/language.js';
import { useAppStore } from '../stores/app-store.js';
import { isLocalCharacter, useAccountCharacterStore } from '../stores/account-character-store.js';
import { InventoryPortrait } from './InventoryPortrait.js';
import { DxSelect } from './kit/Select.js';
import { localWastelandFixture } from '../engine/avatar-test-enabled.js';
import { MenuPage } from './MenuPage.js';
import './character-editor.css';

const COSMETIC_SECTIONS = ['发型', '饰品', '上衣', '裤装', '鞋子'] as const;

const PROPORTIONS: readonly [AccountCharacterProportion, string][] = [
  ['headScale', '头部'], ['shoulderWidth', '肩宽'],
];

function FixturePick<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void;
}) {
  const id=useId();
  return <div className="character-field">
    <label htmlFor={id}>{t(label)}</label>
    <DxSelect id={id} label={t(label)} value={value} onChange={onChange}
      options={options.map(option => ({...option,label:t(option.label)}))} />
  </div>;
}

function CharacterDraft({ initial, userId, token, onDone }: {
  initial: AvatarDNA; userId: string; token: string; onDone: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const update = (apply: (current: AvatarDNA) => AvatarDNA) => setDraft((current) => sanitizeAccountCharacter(apply(current))!);
  const pickGender = (gender: AvatarGender) => update((current) => ({ ...current, gender }));
  const handleSubmit = async () => {
    if (saving) return;
    setFailed(false);
    setSaving(true);
    try {
      if (await useAccountCharacterStore.getState().save(userId, token, draft)) onDone();
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };
  return (
    <form className="character-form" onSubmit={(event) => { event.preventDefault(); void handleSubmit(); }}>
      <div className="character-summary">
        <div className="character-preview"><InventoryPortrait dna={draft} /></div>
        <fieldset disabled={saving} className="character-body-choice">
          <legend>{t('基础体型')}</legend>
          {(['male', 'female'] as const).map(gender => (
            <button key={gender} type="button" className="studio-chip" aria-pressed={draft.gender === gender}
              onClick={() => pickGender(gender)}>{t(gender === 'male' ? '男性' : '女性')} · {ACCOUNT_CHARACTER_HEIGHT_METERS[gender].toFixed(2)} m</button>
          ))}
          <small>{t('比例与装扮只改变外观，不影响属性。')}</small>
        </fieldset>
      </div>
      <fieldset className="character-fields" disabled={saving}>
        <legend>{t('微调比例')}</legend>
        {PROPORTIONS.map(([key, label]) => {
          const [min, max] = ACCOUNT_CHARACTER_PROPORTIONS[key];
          return <label className="character-field" key={key}>
            <span>{t(label)} <small>{Math.round(100 * draft.proportions[key])}%</small></span>
            <input type="range" value={draft.proportions[key]} min={min} max={max} step=".01"
              onChange={(event) => {
                const value = event.currentTarget.valueAsNumber;
                update((current) => ({ ...current, proportions: { ...current.proportions, [key]: value } }));
              }} />
          </label>;
        })}
      </fieldset>
      <fieldset className="character-fields" disabled={saving}>
        <legend>{t('装扮')}</legend>
        {localWastelandFixture ? <>
          <FixturePick label="发型" value={draft.hair.style}
            options={[{value:'short_layered',label:'自然短发'},{value:'bob_cut',label:'贴头短发'}]}
            onChange={style=>update(current=>({...current,hair:{...current.hair,style}}))} />
          <FixturePick label="头饰" value={draft.hair.hat}
            options={[{value:'none',label:'无遮饰'},{value:'captain_cap',label:'旧工作帽'}]}
            onChange={hat=>update(current=>({...current,hair:{...current.hair,hat}}))} />
          <FixturePick label="上衣" value={draft.outfit.top}
            options={[{value:'sailor_shirt',label:'贴身 T 恤'},{value:'adventure_vest',label:'背心'},{value:'coastal_jacket',label:'长袖打底'}]}
            onChange={top=>update(current=>({...current,outfit:{...current.outfit,top}}))} />
          <FixturePick label="裤装" value={draft.outfit.bottom}
            options={[{value:'cargo_pants',label:'工装长裤'},{value:'sailor_shorts',label:'耐磨短裤'}]}
            onChange={bottom=>update(current=>({...current,outfit:{...current.outfit,bottom}}))} />
          <FixturePick label="鞋子" value={draft.outfit.shoes}
            options={[{value:'leather_boots',label:'旧工靴'},{value:'deck_sneakers',label:'低帮鞋'}]}
            onChange={shoes=>update(current=>({...current,outfit:{...current.outfit,shoes}}))} />
        </> : COSMETIC_SECTIONS.map((label) => <div className="character-field" key={label}>
          <span>{t(label)}</span><small>{t('默认')}</small>
        </div>)}
      </fieldset>
      {failed && <p role="alert">{t('保存角色失败，请重试。')}</p>}
      {isLocalCharacter(userId) && <small>{t('本机测试账号的角色只保存在此浏览器。')}</small>}
      <button className="game-btn game-btn--primary" type="submit" disabled={saving}>
        {t(saving ? '保存中…' : '保存角色')}
      </button>
    </form>
  );
}

export function CharacterEditor({ onClose }: { onClose: () => void }) {
  const user = useAppStore((s) => s.user);
  const token = useAppStore((s) => s.token);
  const worlds = useAppStore((s) => s.worlds);
  const saved = useAccountCharacterStore((s) => s.saved);
  const status = useAccountCharacterStore((s) => s.status);
  const activeOwner = useAccountCharacterStore((s) => s.userId);
  const owner = user?.id;
  const legacy = owner ? worlds.find((world) => world.players[owner]?.avatarDna)?.players[owner]?.avatarDna : null;
  const seed = saved ?? sanitizeAccountCharacter(legacy) ?? DEFAULT_AVATAR_DNA;

  return <MenuPage title={t('我的角色')} onBack={onClose}>
    {owner && token && activeOwner === owner && status === 'ready'
      ? <CharacterDraft key={owner} initial={seed} userId={owner} token={token} onDone={onClose} />
      : status === 'error' && owner && token
        ? <div><p role="alert">{t('无法加载角色。')}</p><button type="button" className="game-btn"
            onClick={() => void useAccountCharacterStore.getState().load(owner, token)}>{t('重试')}</button></div>
        : <p role="status">{t('正在加载角色…')}</p>}
  </MenuPage>;
}
