import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { useApp } from '@/app/AppContext';
import type { DialogState, ReturnTarget } from '@/app/store';
import type { SeatedAgent } from '@/app/useOfficeScene';
import type { ZoneLayout } from '@/game/world/officeLayout';
import { DEPARTMENT_NAME_MAX, SEATS_PER_DEPARTMENT, validateDepartmentName } from '@/domain/rules';
import { STATE_LOOK, agentStateOf } from '@/domain/sessionState';
import { ProductCard } from '@/components/cards/ProductCard';

export interface DepartmentCardProps {
  zone: ZoneLayout;
  agents: SeatedAgent[];
  /** 詳細を開いている（閉じているあいだは部署名だけ） */
  open: boolean;
  onToggle: () => void;
  dragging: boolean;
  /** ドラッグ中にこのカードの前後どちらへ入れるかの印 */
  dropMark: 'before' | 'after' | null;
  onDragStart: (e: DragEvent<HTMLButtonElement>) => void;
  onDragEnd: () => void;
  /** ← ↑ は -1、→ ↓ は 1 */
  onMove: (delta: -1 | 1) => void;
}

/**
 * 部署カード1枚。ふだんは部署名だけで、押すと開く。開くと ✎ で名前をその場で変更、右上の × で削除。
 * 下に部署の詳細・依頼文・部署のプロダクト・Claude（セッション）の一覧と、それぞれの「＋ 追加」
 */
export function DepartmentCard({ zone, agents, open, onToggle, dragging, dropMark, onDragStart, onDragEnd, onMove }: DepartmentCardProps) {
  const { state, dispatch, actions } = useApp();
  const { dept } = zone;
  const zoneId = dept.id;
  const products = state.products.filter((p) => p.departmentId === zoneId);
  const request = state.requests[zoneId];
  const full = agents.length >= SEATS_PER_DEPARTMENT;

  const openDialog = (dialog: DialogState, returnTo: ReturnTarget) => dispatch({ type: 'dialog/open', dialog, returnTo });

  // ---------- 部署名のその場編集 ----------
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [disabled, setDisabled] = useState(false);
  /** editing → saving → closed。閉じた後の blur で保存しないようにする */
  const phase = useRef<'editing' | 'saving' | 'closed'>('closed');
  const before = useRef('');
  const inputRef = useRef<HTMLInputElement>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const focusInput = useRef(false);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (wasEditing.current) {
      editRef.current?.focus();
    }
    wasEditing.current = editing;
  }, [editing]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: error・disabled は保存の失敗・完了の合図（そのときだけ入力欄へフォーカスを戻す）
  useEffect(() => {
    if (focusInput.current) {
      focusInput.current = false;
      inputRef.current?.focus();
    }
  }, [error, disabled]);

  const beginEdit = () => {
    before.current = dept.name;
    phase.current = 'editing';
    setValue(dept.name);
    setError('');
    setDisabled(false);
    setEditing(true);
  };
  const close = () => {
    if (phase.current === 'closed') return;
    phase.current = 'closed';
    setEditing(false);
  };
  const showError = (msg: string) => {
    focusInput.current = true;
    setError(msg);
  };
  const commit = async () => {
    if (phase.current !== 'editing') return;
    const check = validateDepartmentName(value);
    if (!check.ok) return showError(check.error);
    if (check.name === before.current) return close();
    phase.current = 'saving';
    setDisabled(true);
    const res = await actions.renameDepartment(zoneId, check.name);
    phase.current = 'editing';
    if (res.ok) return close(); // 名前はストアが持つ
    focusInput.current = true;
    setDisabled(false);
    setError(res.error);
  };

  const style = { '--zc': dept.color } as CSSProperties;
  const cls = ['zc', dragging ? 'dragging' : '', dropMark ? `drop-${dropMark}` : ''].filter(Boolean).join(' ');

  return (
    <div className={cls} style={style} data-zone-card={zoneId}>
      <div className="zn">
        <button
          type="button"
          className="zgrip"
          draggable
          title="ドラッグで並び替え（← → キーでも動かせます）"
          data-zone-id={zoneId}
          aria-label={`${dept.name}を並び替え（← → キーで移動）`}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onKeyDown={(e) => {
            const delta = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
            if (!delta) return;
            e.preventDefault();
            onMove(delta);
          }}
        >
          ⠿
        </button>
        <b>
          <i className="zcode">{zone.code}</i>
          <button
            type="button"
            className="zname"
            hidden={editing}
            aria-expanded={open}
            onClick={onToggle}
          >
            {dept.name}
            <i className="zchev" aria-hidden="true" />
          </button>
          {editing ? (
            <>
              <input
                ref={inputRef}
                className="zinput"
                type="text"
                value={value}
                maxLength={DEPARTMENT_NAME_MAX}
                disabled={disabled}
                aria-label="部署名"
                aria-invalid={error ? 'true' : undefined}
                onChange={(e) => {
                  setValue(e.target.value);
                  setError('');
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return; // 日本語入力の変換確定の Enter は無視
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void commit();
                  }
                  if (e.key === 'Escape' && phase.current === 'editing') {
                    e.preventDefault();
                    close();
                  }
                }}
                // 外をクリックしたら保存。ただし不正な入力なら破棄して元に戻す（入力欄に閉じ込めない）
                onBlur={() => {
                  if (phase.current !== 'editing') return;
                  if (validateDepartmentName(value).ok) void commit();
                  else close();
                }}
              />
              <span className="zerr" role="alert">
                {error}
              </span>
            </>
          ) : null}
          <button
            ref={editRef}
            type="button"
            className="zedit"
            hidden={editing || !open}
            title="部署名を変更"
            aria-label={`${dept.name}の名前を変更`}
            onClick={beginEdit}
          >
            ✎
          </button>
        </b>
        <button
          type="button"
          className="zdel"
          hidden={!open}
          title="部署を削除"
          aria-haspopup="dialog"
          aria-label={`${dept.name}を削除`}
          onClick={() => openDialog({ kind: 'deleteDepartment', zoneId }, { zoneId })}
        >
          ×
        </button>
      </div>

      {open ? (
        <>
          <button type="button" className="padd" aria-haspopup="dialog" onClick={() => openDialog({ kind: 'departmentDetail', zoneId }, { zoneId })}>
            部署の詳細
          </button>

          <div className="zr">{request !== undefined ? `依頼:「${request}」` : ''}</div>

          <section className="zprod">
            <h3 className="zprodh">
              プロダクト<span className="pcount">{products.length}</span>
            </h3>
            <ul className="pitems" aria-label={`${dept.name}のプロダクト`}>
              {products.length ? products.map((p) => <ProductCard key={p.id} product={p} />) : <li className="pempty">プロダクトはありません</li>}
            </ul>
            <button
              type="button"
              className="padd"
              aria-haspopup="dialog"
              data-zone-id={zoneId}
              onClick={() => openDialog({ kind: 'productForm', zoneId }, { zoneId })}
            >
              ＋ プロダクトを追加
            </button>
          </section>

          <h3 className="zprodh zagenth">
            Claude<span className="pcount">{agents.length}</span>
          </h3>
          <ul className="zagents" aria-label={`${dept.name}の Claude`}>
            {agents.map((a) => {
              const session = state.sessions.find((s) => s.id === a.sessionId);
              const agentState = agentStateOf(session);
              const look = STATE_LOOK[agentState];
              return (
                <li key={a.id}>
                  <button
                    type="button"
                    className="zagent"
                    aria-haspopup="dialog"
                    title={look.label}
                    aria-label={`${a.name}（${look.label}）`}
                    data-state={agentState}
                    data-agent-id={a.id}
                    onClick={() => openDialog({ kind: 'agentMenu', agentId: a.id }, { agentId: a.id })}
                  >
                    <i
                      className="dot"
                      style={{
                        background: agentState === 'unlinked' ? 'transparent' : look.color,
                        ...(agentState === 'unlinked' ? { boxShadow: `inset 0 0 0 1.5px ${look.color}` } : {}),
                      }}
                    />
                    {a.name}
                    <span className="zstate">{look.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          <button
            type="button"
            className="padd"
            aria-haspopup="dialog"
            disabled={full}
            data-zone-id={zoneId}
            data-role="add-session"
            onClick={() => openDialog({ kind: 'addSession', zoneId }, { zoneId })}
          >
            {full ? `満席です（${SEATS_PER_DEPARTMENT}席）` : '＋ セッションを追加'}
          </button>

          <button
            type="button"
            className="padd pflow"
            data-role="flow"
            aria-haspopup="dialog"
            data-zone-id={zoneId}
            onClick={() => openDialog({ kind: 'flow', zoneId }, { zoneId })}
          >
            ⛓ フロー（セッションをつないでスキルを順に実行）
          </button>
        </>
      ) : null}
    </div>
  );
}
