"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BellIcon, Check, CheckCheck, Trash2 } from "lucide-react";
import { useI18n } from "@/components/i18n/LocaleProvider";
import {
  deleteNotification,
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/app/notifications/actions";

function safeHref(value) {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : null;
}

export default function NotificationBell({ user, mobile = false, onNavigate }) {
  const { locale, t } = useI18n();
  const accountId = user?.id ?? null;
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pending, setPending] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    if (!accountId) return undefined;
    let alive = true;
    const load = async () => {
      try {
        const result = await getNotifications(accountId, { page: 1, limit: 10 });
        if (!alive || !result?.ok) return;
        setItems(Array.isArray(result.data?.data) ? result.data.data : []);
        setUnreadCount(Number(result.data?.meta?.unreadCount ?? 0));
      } catch {
        // Keep navbar silent when notifications backend is disabled or offline.
      }
    };
    load();
    return () => { alive = false; };
  }, [accountId]);

  useEffect(() => {
    if (mobile) return undefined;
    function onDocMouseDown(event) {
      if (boxRef.current && !boxRef.current.contains(event.target)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [mobile]);

  async function toggleOpen() {
    const next = !open;
    setOpen(next);
    if (next && accountId) {
      setPending(true);
      try {
        const result = await getNotifications(accountId, { page: 1, limit: 10 });
        if (result?.ok) {
          setItems(Array.isArray(result.data?.data) ? result.data.data : []);
          setUnreadCount(Number(result.data?.meta?.unreadCount ?? 0));
        }
      } catch {
        // Ignore silent fetch failures in navbar popup.
      } finally {
        setPending(false);
      }
    }
  }

  async function handleMarkOne(id) {
    if (!accountId) return;
    const result = await markNotificationRead(accountId, id);
    if (!result?.ok) return;
    setItems((current) => current.map((item) => (item.id === id ? { ...item, isRead: true } : item)));
    setUnreadCount(Number(result.data?.unreadCount ?? 0));
  }

  async function handleMarkAll() {
    if (!accountId) return;
    const result = await markAllNotificationsRead(accountId);
    if (!result?.ok) return;
    setItems((current) => current.map((item) => ({ ...item, isRead: true })));
    setUnreadCount(0);
  }

  async function handleDelete(id) {
    if (!accountId) return;
    const result = await deleteNotification(accountId, id);
    if (!result?.ok) return;
    setItems((current) => current.filter((item) => item.id !== id));
    setUnreadCount(Number(result.data?.unreadCount ?? 0));
  }

  function formatTimestamp(dateString) {
    const ts = Date.parse(dateString || "");
    if (!Number.isFinite(ts)) return "";
    return new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(ts);
  }

  const panelBody = (
    <div className="space-y-2 text-xs">
      <div className="flex items-center justify-between gap-2 pb-1 border-b border-border">
        <span className="font-semibold text-sm">{t("thông báo")}</span>
        {accountId && unreadCount > 0 && (
          <button
            type="button"
            className="inline-flex items-center gap-1 text-primary font-medium hover:underline cursor-pointer"
            onClick={handleMarkAll}
          >
            <CheckCheck size={14} />
            <span>{t("Đọc tất cả")}</span>
          </button>
        )}
      </div>

      {!accountId ? (
        <div className="space-y-2 py-1">
          <p className="opacity-70">{t("Đăng nhập để xem thông báo của bạn.")}</p>
          <Link href="/auth" className="inline-block font-semibold text-primary hover:underline" onClick={() => { setOpen(false); onNavigate?.(); }}>
            {t("Đăng nhập")}
          </Link>
        </div>
      ) : pending && items.length === 0 ? (
        <p className="opacity-70 py-2">{t("Đang tải…")}</p>
      ) : items.length === 0 ? (
        <p className="opacity-70 py-2">{t("Chưa có thông báo mới.")}</p>
      ) : (
        <ul className="max-h-72 overflow-y-auto space-y-1.5" aria-label={t("Danh sách thông báo")}>
          {items.map((item) => {
            const href = safeHref(item.href);
            return (
              <li
                key={item.id}
                className={`rounded-md p-2 border transition ${
                  item.isRead ? "border-transparent opacity-80" : "border-primary/30 bg-primary/5"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    {href ? (
                      <Link
                        href={href}
                        className="font-semibold block hover:text-primary"
                        onClick={() => {
                          if (!item.isRead) handleMarkOne(item.id);
                          setOpen(false);
                          onNavigate?.();
                        }}
                      >
                        {item.title}
                      </Link>
                    ) : (
                      <p className="font-semibold">{item.title}</p>
                    )}
                    {item.body && <p className="opacity-75 mt-0.5 line-clamp-2">{item.body}</p>}
                    <span className="text-[11px] opacity-60">{formatTimestamp(item.createdAt)}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!item.isRead && (
                      <button
                        type="button"
                        className="p-1 rounded hover:bg-secondary-bg cursor-pointer"
                        title={t("Đánh dấu đã đọc")}
                        aria-label={t("Đánh dấu đã đọc")}
                        onClick={() => handleMarkOne(item.id)}
                      >
                        <Check size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="p-1 rounded hover:bg-secondary-bg text-red-500 cursor-pointer"
                      title={t("Xóa thông báo")}
                      aria-label={t("Xóa thông báo")}
                      onClick={() => handleDelete(item.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  if (mobile) {
    return (
      <div className="block md:hidden w-full">
        <button type="button" className="btn-avt w-full" onClick={toggleOpen} aria-expanded={open}>
          <span className="relative inline-flex">
            <BellIcon />
            {accountId && unreadCount > 0 && (
              <span className="absolute -top-1.5 -right-2 min-w-4 h-4 px-1 rounded-full bg-[#FF5454] text-white text-[10px] font-bold flex items-center justify-center">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </span>
          <span>{t("thông báo")}</span>
        </button>
        {open && <div className="mt-2 pl-2" role="region" aria-label={t("thông báo")}>{panelBody}</div>}
      </div>
    );
  }

  return (
    <div
      className="relative flex items-center"
      ref={boxRef}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setOpen(false);
          event.currentTarget.querySelector("button")?.focus();
        }
      }}
    >
      <button
        type="button"
        className="relative cursor-pointer flex items-center"
        aria-label={t("thông báo")}
        aria-expanded={open}
        onClick={toggleOpen}
      >
        <BellIcon />
        {accountId && unreadCount > 0 && (
          <span className="absolute -top-2 -right-2 min-w-4 h-4 px-1 rounded-full bg-[#FF5454] text-white text-[10px] font-bold flex items-center justify-center">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>
      {open && (
        <div
          role="region"
          aria-label={t("thông báo")}
          className="bg-card text-card-foreground border border-border rounded-lg shadow-xl p-3.5 w-80 absolute right-0 top-full mt-3 z-50"
        >
          {panelBody}
        </div>
      )}
    </div>
  );
}
