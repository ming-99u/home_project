"use client";

/**
 * 2차 가공 규칙 편집기 — 휴대폰 브라우저에서도 고칠 수 있게 단순한 textarea.
 * 저장하면 새 버전이 되고, 이전 버전은 오른쪽(아래) 이력에서 불러와 되돌릴 수 있다.
 */
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useEffect, useState } from "react";

interface Version {
  id: number;
  version: string;
  note: string | null;
  is_current: boolean;
  created_by: string | null;
  created_at: string;
}

export default function RulesEditor() {
  const [body, setBody] = useState("");
  const [loadedBody, setLoadedBody] = useState("");
  const [current, setCurrent] = useState<Version | null>(null);
  const [history, setHistory] = useState<Version[]>([]);
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetch("/api/admin/rules");
    if (!res.ok) {
      setStatus(res.status === 403 ? "운영자 계정으로 로그인해야 해요." : "불러오지 못했어요.");
      return;
    }
    const data = await res.json();
    setCurrent(data.current ?? null);
    setHistory(data.history ?? []);
    const text = data.current?.body ?? "";
    setBody(text);
    setLoadedBody(text);
  }

  useEffect(() => {
    load();
  }, []);

  const dirty = body !== loadedBody;

  async function save() {
    if (!dirty) return;
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch("/api/admin/rules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, note }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "저장 실패");
      setStatus(data.changed ? `저장했어요 — 새 버전 ${data.version} (이전 ${data.previous ?? "없음"})` : "바뀐 내용이 없어요.");
      setNote("");
      await load();
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "저장 실패");
    } finally {
      setBusy(false);
    }
  }

  async function loadVersion(id: number) {
    const res = await fetch(`/api/admin/rules?id=${id}`);
    if (!res.ok) return;
    const { version } = await res.json();
    setBody(version.body);
    setStatus(`버전 ${version.version} 을 불러왔어요. 저장하면 이 내용이 새 현재 버전이 돼요.`);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <Text color="secondary">
            현재 버전 <strong className="text-[var(--text)]">{current?.version ?? "—"}</strong>
            {current && <> · {current.created_at.slice(0, 16).replace("T", " ")} · {current.created_by}</>}
          </Text>
          <span className="flex items-center gap-2">
            <Text color="secondary">{body.length.toLocaleString()}자</Text>
            {dirty && <Badge variant="warning" label="수정됨" />}
          </span>
        </div>
        <TextArea
          label="규칙 본문"
          isLabelHidden
          value={body}
          onChange={setBody}
          hasSpellCheck={false}
          rows={28}
          width="100%"
          controlClassName="font-mono"
        />
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <TextInput
            label="변경 메모"
            isLabelHidden
            value={note}
            onChange={setNote}
            placeholder="무엇을 왜 바꿨나요 (이력에 남아요)"
            containerClassName="min-w-[200px] flex-1"
          />
          <Button label={busy ? "저장 중…" : "새 버전으로 저장"} variant="primary" onClick={save} isDisabled={!dirty || busy} />
          <Button label="되돌리기" variant="secondary" onClick={() => setBody(loadedBody)} isDisabled={!dirty || busy} />
        </div>
        {status && <Banner status="info" title={status} role="status" className="mt-2" />}
      </section>

      <aside>
        <Heading level={3} accessibilityLevel={2} className="mb-2">버전 이력</Heading>
        <Card padding={0}>
          <ul className="divide-y divide-[var(--border)]">
            {history.map((v) => (
              <li key={v.id} className="px-3 py-2.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Text type="code" weight="semibold">{v.version}</Text>
                    {v.is_current && <Badge variant="info" label="현재" />}
                  </span>
                  {!v.is_current && <Button label="불러오기" variant="ghost" size="sm" onClick={() => loadVersion(v.id)} />}
                </div>
                <Text as="div" display="block" color="secondary" className="mt-0.5">
                  {v.created_at.slice(0, 16).replace("T", " ")} · {v.created_by}
                </Text>
                {v.note && <Text as="div" display="block" className="mt-0.5">{v.note}</Text>}
              </li>
            ))}
            {!history.length && <li className="px-3 py-3"><Text color="secondary">아직 이력이 없어요.</Text></li>}
          </ul>
        </Card>
      </aside>
    </div>
  );
}
