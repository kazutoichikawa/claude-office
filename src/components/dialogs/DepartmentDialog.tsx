import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useApp, useWorld } from '@/app/AppContext';
import type { DialogState, ReturnTarget } from '@/app/store';
import { useSeatOrder, type SeatedAgent } from '@/app/useOfficeScene';
import type { ZoneLayout } from '@/game/world/officeLayout';
import { DEPARTMENT_NAME_MAX, SEATS_PER_DEPARTMENT, validateDepartmentName } from '@/domain/rules';
import { STATE_LOOK, agentStateOf } from '@/domain/sessionState';
import { Modal } from '@/components/dialogs/Modal';
import { ProductCard } from '@/components/dialogs/ProductCard';

const TITLE_ID = 'ddlg-title';

/**
 * 部署のモーダル。フロアの看板（部署名）を押すと開く。
 * ここから開く画面（プロダクト・Claude のメニューなど）はこの上に重なり、閉じるとここへ戻る
 */
export function DepartmentDialog() {
  const { state, dispatch } = useApp();
  const { zones } = useWorld();
  const { byZone } = useSeatOrder();
  const zone = zones.find((z) => z.dept.id === state.departmentId);

  const lastId = useRef<string | null>(null);
  if (zone) lastId.current = zone.dept.id;
  const returnFocus = useCallback(
    () => (lastId.current ? document.querySelector<HTMLElement>(`.zlabel[data-zone-id="${CSS.escape(lastId.current)}"]`) : null),
    [],
  );
  const close = () => dispatch({ type: 'department/close' });

  return (
    <Modal open={!!zone} labelledBy={TITLE_ID} className="dlg ddlg" onClose={close} returnFocus={returnFocus}>
      {zone ? <DepartmentDetail key={zone.dept.id} zone={zone} order={zones.map((z) => z.dept.id)} agents={byZone[zone.dept.id] ?? []} onClose={close} /> : null}
    </Modal>
  );
}

interface DepartmentDetailProps {
  zone: ZoneLayout;
  /** 部署の並び順（ID） */
  order: string[];
  agents: SeatedAgent[];
  onClose: () => void;
}

/** 部署の中身：名前（✎ でその場で変更）・プロジェクト・依頼文・プロダクト・Claude の一覧・フロー・並び順・削除 */
function DepartmentDetail({ zone, order, agents, onClose }: DepartmentDetailProps) {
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

  // ---------- 並び順 ----------
  const index = order.indexOf(zoneId);
  const [moving, setMoving] = useState(false);
  const move = async (delta: -1 | 1) => {
    const ids = [...order];
    [ids[index], ids[index + delta]] = [ids[index + delta], ids[index]];
    setMoving(true);
    await actions.reorderDepartments(ids);
    setMoving(false);
  };

  return (
    <div className="dept" data-zone-card={zoneId}>
      <div className="dhead" style={{ '--zc': dept.color } as CSSProperties}>
        <h2 className="dtitle" id={TITLE_ID}>
          <i className="zcode">{zone.code}</i>
          <span hidden={editing}>{dept.name}</span>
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
            hidden={editing}
            title="部署名を変更"
            aria-label={`${dept.name}の名前を変更`}
            onClick={beginEdit}
          >
            ✎
          </button>
        </h2>
        <button type="button" className="dclose" aria-label="閉じる" onClick={onClose}>
          ✕
        </button>
      </div>

      <button
        type="button"
        className="padd"
        data-role="project"
        aria-haspopup={dept.claudeProjectUrl ? undefined : 'dialog'}
        onClick={() => openDialog({ kind: 'departmentProject', zoneId }, { zoneId })}
      >
        {dept.claudeProjectUrl ? 'Claude のプロジェクトを開く' : 'Claude のプロジェクトを紐づける'}
      </button>

      {request !== undefined ? <div className="zr">{`依頼:「${request}」`}</div> : null}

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

      <div className="dfoot">
        <button type="button" className="dbtn" disabled={moving || index <= 0} onClick={() => void move(-1)}>
          ← 前へ
        </button>
        <button type="button" className="dbtn" disabled={moving || index >= order.length - 1} onClick={() => void move(1)}>
          次へ →
        </button>
        <button
          type="button"
          className="dbtn zdel"
          aria-haspopup="dialog"
          onClick={() => openDialog({ kind: 'deleteDepartment', zoneId }, { zoneId })}
        >
          部署を削除
        </button>
      </div>
    </div>
  );
}
