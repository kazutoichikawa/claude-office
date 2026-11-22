import { useState } from 'react';
import { useApp } from '../../../app/AppContext';
import type { ZoneLayout } from '../../../game/world/officeLayout';
import { DEPARTMENT_NAME_MAX, validateDepartmentName } from '../../../domain/rules';
import { useUntilClosed } from '../Modal';
import { ConfirmFooter, DialogHeader, ErrorLine, UrlForm, useFieldForm, type Nav } from './parts';

/** 部署の追加 */
export function CreateDepartment({ nav, initialValue, initialError }: { nav: Nav; initialValue?: string; initialError?: string }) {
  const { actions } = useApp();
  const untilClosed = useUntilClosed();
  const [value, setValue] = useState(initialValue ?? '');
  const { inputRef, error, setError, busy, setBusy, fail } = useFieldForm(initialError);

  const onSubmit = async () => {
    const check = validateDepartmentName(value);
    if (!check.ok) return fail(check.error);
    setBusy(true);
    const res = await untilClosed(actions.createDepartment(check.name));
    if (!res) return;
    if (res.ok) return nav.close();
    fail(res.error);
  };

  return (
    <>
      <DialogHeader title="部署を追加" onClose={nav.close} />
      <form
        className="dform"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void onSubmit();
        }}
      >
        <p className="dlead">新しい部署（部屋）をオフィスの空いている場所に作ります。色と仕事は自動で決まります。</p>
        <label className="dfield">
          <span className="dfieldname">部署名</span>
          <input
            ref={inputRef}
            className="dinput"
            type="text"
            maxLength={DEPARTMENT_NAME_MAX}
            placeholder="例: 営業部"
            autoComplete="off"
            value={value}
            disabled={busy}
            aria-invalid={error ? 'true' : undefined}
            onChange={(e) => {
              setValue(e.target.value);
              setError('');
            }}
          />
        </label>
        <ErrorLine error={error} />
        <div className="dfoot">
          <button type="button" className="dbtn" disabled={busy} onClick={nav.close}>
            キャンセル
          </button>
          <button type="submit" className="dbtn primary" disabled={busy}>
            {busy ? '追加しています…' : '追加する'}
          </button>
        </div>
      </form>
    </>
  );
}

/** 部署削除の確認 */
export function DeleteDepartment({ nav, zone, initialError }: { nav: Nav; zone: ZoneLayout; initialError?: string }) {
  const { state, actions } = useApp();
  const [error, setError] = useState(initialError ?? '');
  const zoneId = zone.dept.id;
  const list = state.sessions.filter((s) => s.departmentId === zoneId);
  const linked = !!zone.dept.claudeProjectUrl || list.some((s) => s.url);
  return (
    <>
      <DialogHeader zone={zone} title={zone.dept.name} onClose={nav.close} />
      <p className="dlead">
        {list.length
          ? `部署「${zone.dept.name}」を削除します。座っている Claude ${list.length}人（とそのセッション）も削除されます。この操作は元に戻せません。`
          : `部署「${zone.dept.name}」を削除します。この操作は元に戻せません。`}
      </p>
      <p className="dnote">
        {linked
          ? 'Claude Desktop 側のプロジェクトやセッションは削除されません。不要なら Claude Desktop で削除してください。'
          : '削除すると部屋がなくなり、空いた場所には次に追加する部署が入ります。'}
      </p>
      <ErrorLine error={error} />
      <ConfirmFooter
        backLabel="キャンセル"
        onBack={nav.close}
        onOk={() => actions.deleteDepartment(zoneId)}
        onError={setError}
        onDone={nav.close}
      />
    </>
  );
}

/**
 * 部署のプロジェクト：Claude Desktop でプロジェクト一覧を開き（開くのは画面に入ったとき）、作ったプロジェクトの URL を貼る。
 * - 部署の詳細から（agentId なし）：キャンセルで閉じ、紐づけたら閉じる
 * - Claude のメニューから（agentId あり）：戻るでメニューへ、紐づけたら続けてセッションの紐づけへ
 */
export function ProjectForm({ nav, zone, agentId }: { nav: Nav; zone: ZoneLayout; agentId?: string }) {
  const { actions } = useApp();
  const zoneId = zone.dept.id;
  return (
    <UrlForm
      nav={nav}
      zone={zone}
      title={zone.dept.name}
      lead={`Claude Desktop でプロジェクト一覧を開きました。「新規プロジェクト」で「${zone.dept.name}」のプロジェクトを作成したら、その URL をここに貼ってください。`}
      fieldName="プロジェクトの URL"
      {...(agentId
        ? {
            onBack: () => nav.go({ kind: 'agentMenu', agentId }),
            done: () => nav.go({ kind: 'sessionUrl', agentId }),
          }
        : { onBack: nav.close, backLabel: 'キャンセル' })}
      submit={(url) => actions.linkProject(zoneId, url)}
    />
  );
}
