"use client";

import { useState } from "react";
import { Flag, Send } from "lucide-react";
import { useI18n } from "@/components/i18n/LocaleProvider";
import { forumReportInput } from "@/lib/forum-api-model.mjs";
import ForumDialog from "./ForumDialog";

export default function ReportDialog({ post, pending = false, onSubmit, onClose }) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  async function handleSubmit(event) {
    event.preventDefault();
    let validated;
    try {
      validated = forumReportInput({ reason });
    } catch (err) {
      setError(err.message);
      return;
    }
    setError("");
    const result = await onSubmit(post.id, validated.reason);
    if (result?.ok) {
      onClose();
    } else if (result?.error) {
      setError(result.error);
    }
  }

  return (
    <ForumDialog title={t("Báo cáo bài viết")} onClose={onClose}>
      <p className="forum-muted">{t("Cho chúng mình biết lý do bài viết này vi phạm nguyên tắc cộng đồng.")}</p>
      <form className="forum-form" onSubmit={handleSubmit}>
        <label>
          {t("Lý do báo cáo")}
          <textarea
            name="reason"
            required
            rows={4}
            maxLength={2000}
            value={reason}
            disabled={pending}
            onChange={(event) => setReason(event.target.value)}
            placeholder={t("Mô tả ngắn gọn vấn đề của bài viết…")}
          />
        </label>
        <span className="forum-field-count">{[...reason].length}/2000</span>
        {error && <p role="alert" className="forum-error">{t(error)}</p>}
        <div className="forum-form-footer">
          <button type="button" className="forum-button" onClick={onClose}>{t("Hủy")}</button>
          <button type="submit" className="forum-button forum-primary" disabled={pending}>
            {pending ? <Send size={16} /> : <Flag size={16} />}
            {pending ? t("Đang gửi…") : t("Gửi báo cáo")}
          </button>
        </div>
      </form>
    </ForumDialog>
  );
}
