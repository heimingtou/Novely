'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSession } from '@/components/auth/SessionProvider';
import { useLibrary } from './useLibrary';
import { useRouter } from 'next/navigation';
import { useSiteTheme } from '@/components/theme/SiteTheme';
import Link from 'next/link';
import { useI18n } from '@/components/i18n/LocaleProvider';
import {
  Clock,
  Trash2,
  Search,
  Play,
  ChevronRight,
  Library as LibraryIcon,
  BookMarked,
  Highlighter,
  X,
  RotateCw,
  Pencil,
} from 'lucide-react';
import {
  READING_STATUSES,
  READING_STATUS_LABELS,
  countBookmarkStatuses,
  filterAndSortBookmarks,
  filterAndSortHistory,
  filterClippings,
  splitCategories,
} from '@/lib/library-model.mjs';
import './lib.css';

export default function LibraryPage() {
  const { user } = useSession();
  return <AccountLibrary key={user?.id ?? 'guest'} accountId={user?.id ?? null} />;
}

function LibrarySkeleton({ count = 4 }) {
  return (
    <div className="history-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="history-card is-skeleton">
          <div className="card-cover-wrapper skeleton-box" />
          <div className="card-info">
            <div className="skeleton-line short" />
            <div className="skeleton-line title" />
            <div className="skeleton-line medium" />
            <div className="skeleton-line full" />
          </div>
        </div>
      ))}
    </div>
  );
}

function AccountLibrary({ accountId }) {
  const { locale, t } = useI18n();
  const [activeTab, setActiveTab] = useState('history'); // 'history' | 'bookmarks' | 'clippings'
  const {
    historyList,
    bookmarkList,
    clippings,
    pending,
    error,
    updatingStatusId,
    reload,
    remove,
    clear,
    updateStatus,
    removeClipping,
    updateClippingNote,
  } = useLibrary(accountId);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [historySort, setHistorySort] = useState('recent');
  const [bookmarkSort, setBookmarkSort] = useState('recent');
  const [notice, setNotice] = useState('');
  const [editingClippingKey, setEditingClippingKey] = useState(null);
  const [noteDraft, setNoteDraft] = useState('');
  const { theme } = useSiteTheme();
  const isDarkMode = theme === 'dark';
  const router = useRouter();

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const handleClearHistory = async () => {
    if (!confirm(t('Bạn có chắc muốn xóa lịch sử?'))) return;
    const result = await clear();
    if (result?.ok) setNotice('Đã xóa lịch sử đọc.');
  };

  const handleRemoveHistoryItem = async (id, event) => {
    event.preventDefault();
    event.stopPropagation();
    const result = await remove(id, true);
    if (result?.ok) setNotice('Đã xóa truyện khỏi lịch sử đọc.');
  };

  const handleRemoveBookmarkItem = async (id, event) => {
    event.preventDefault();
    event.stopPropagation();
    const result = await remove(id, false);
    if (result?.ok) setNotice('Đã bỏ lưu truyện khỏi tủ sách.');
  };

  const handleStatusChange = async (novelId, nextStatus) => {
    const result = await updateStatus(novelId, nextStatus);
    if (result?.ok) setNotice('Đã cập nhật trạng thái đọc.');
  };

  const handleRestoreDefault = () => router.push('/');

  const resetFilters = () => {
    setSearchTerm('');
    setStatusFilter('all');
  };

  const formatTimeAgo = (dateString) => {
    const diff = Math.floor((new Date() - new Date(dateString)) / 1000);
    if (diff < 60) return t('Vừa xong');
    const relativeTime = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    if (diff < 3600) return relativeTime.format(-Math.floor(diff / 60), 'minute');
    if (diff < 86400) return relativeTime.format(-Math.floor(diff / 3600), 'hour');
    return relativeTime.format(-Math.floor(diff / 86400), 'day');
  };

  const statusCounts = useMemo(() => countBookmarkStatuses(bookmarkList), [bookmarkList]);

  const historyById = useMemo(
    () => new Map(historyList.map((item) => [item.id, item])),
    [historyList],
  );

  const filteredHistory = useMemo(
    () => filterAndSortHistory(historyList, { query: searchTerm, sort: historySort, translate: t }),
    [historyList, searchTerm, historySort, t],
  );

  const filteredBookmarks = useMemo(
    () => filterAndSortBookmarks(bookmarkList, { query: searchTerm, status: statusFilter, sort: bookmarkSort, translate: t }),
    [bookmarkList, searchTerm, statusFilter, bookmarkSort, t],
  );

  const filteredClippings = useMemo(
    () => filterClippings(clippings, searchTerm),
    [clippings, searchTerm],
  );

  const renderCategories = (rawCategory) => {
    const categories = splitCategories(rawCategory);
    if (categories.length === 0) return null;
    return <span className="card-category">{categories.map((name) => t(name)).join(', ')}</span>;
  };

  const hasFilterQuery = searchTerm.trim().length > 0 || (activeTab === 'bookmarks' && statusFilter !== 'all');

  return (
    <div className={`library-container ${isDarkMode ? 'dark-mode' : 'light-mode'}`}>
      <div className="library-content">
        {/* Header thư viện */}
        <div className="library-header">
          <div className="library-title-box">
            <div className="library-icon-badge">
              <LibraryIcon size={26} />
            </div>
            <div>
              <h1 className="library-title">{t('Thư viện của bạn')}</h1>
              <p className="library-subtitle">
                {accountId == null ? t('Dữ liệu local trên thiết bị này') : t('Dữ liệu thư viện tài khoản')}
              </p>
            </div>
          </div>

          <div className="library-search-box">
            <Search size={18} className="search-icon" />
            <input
              id="library-search"
              name="librarySearch"
              type="text"
              aria-label={t('Tìm kiếm')}
              placeholder={t('Tìm kiếm truyện trong thư viện...')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button
                type="button"
                className="search-clear-btn"
                aria-label={t('Xóa tìm kiếm')}
                onClick={() => setSearchTerm('')}
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="library-error-banner" role="alert">
            <span>{t(error)}</span>
            <button type="button" className="library-retry-btn" onClick={reload}>
              <RotateCw size={15} />
              <span>{t('Thử lại')}</span>
            </button>
          </div>
        )}

        {notice && (
          <p className="library-notice" role="status">
            {t(notice)}
          </p>
        )}

        {/* Thanh chuyển đổi Tab */}
        <div className="library-tabs-bar">
          <div className="library-tabs" role="tablist" aria-label={t('Danh mục thư viện')}>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'history'}
              className={`lib-tab ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => setActiveTab('history')}
            >
              <Clock size={17} />
              <span>{t('Đã đọc gần đây')}</span>
              <span className="tab-count">{historyList.length}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'bookmarks'}
              className={`lib-tab ${activeTab === 'bookmarks' ? 'active' : ''}`}
              onClick={() => setActiveTab('bookmarks')}
            >
              <BookMarked size={17} />
              <span>{t('Tủ sách đã lưu')}</span>
              <span className="tab-count">{bookmarkList.length}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'clippings'}
              className={`lib-tab ${activeTab === 'clippings' ? 'active' : ''}`}
              onClick={() => setActiveTab('clippings')}
            >
              <Highlighter size={17} />
              <span>{t('Trích đoạn')}</span>
              <span className="tab-count">{clippings.length}</span>
            </button>
          </div>

          <div className="library-toolbar-controls">
            {activeTab !== 'clippings' && (
              <select
                id="library-sort"
                name="librarySort"
                aria-label={t('Sắp xếp')}
                className="library-sort-select"
                value={activeTab === 'history' ? historySort : bookmarkSort}
                onChange={(e) => (
                  activeTab === 'history'
                    ? setHistorySort(e.target.value)
                    : setBookmarkSort(e.target.value)
                )}
              >
                <option value="recent">{t(activeTab === 'history' ? 'Đọc gần nhất' : 'Cập nhật gần nhất')}</option>
                {activeTab === 'history'
                  ? <option value="progress">{t('Tiến độ cao nhất')}</option>
                  : <option value="chapters">{t('Nhiều chương nhất')}</option>}
                <option value="title">{t('Tên truyện (A-Z)')}</option>
              </select>
            )}

            {activeTab === 'history' && historyList.length > 0 && (
              <button type="button" className="clear-history-btn" onClick={handleClearHistory}>
                <Trash2 size={16} />
                <span>{t('Xóa lịch sử')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Bộ lọc trạng thái cho Tủ sách */}
        {activeTab === 'bookmarks' && bookmarkList.length > 0 && (
          <div className="status-filter-bar" role="group" aria-label={t('Lọc theo trạng thái đọc')}>
            {[
              { key: 'all', label: 'Tất cả' },
              ...READING_STATUSES.map((key) => ({ key, label: READING_STATUS_LABELS[key] })),
              ...(statusCounts.unknown > 0 ? [{ key: 'unknown', label: READING_STATUS_LABELS.unknown }] : []),
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                className={`status-pill ${statusFilter === item.key ? 'active' : ''}`}
                aria-pressed={statusFilter === item.key}
                onClick={() => setStatusFilter(item.key)}
              >
                <span>{t(item.label)}</span>
                <span className="status-pill-count">{statusCounts[item.key] ?? 0}</span>
              </button>
            ))}
          </div>
        )}

        {/* Tab 1: Đã đọc gần đây */}
        {activeTab === 'history' && (
          pending && accountId != null ? (
            <LibrarySkeleton />
          ) : filteredHistory.length > 0 ? (
            <div className="history-grid">
              {filteredHistory.map((novel) => {
                const detailHref = novel.detailHref || `/novels/${novel.slug}`;
                const targetHref = novel.resumeHref || detailHref;
                const chapterLabel = novel.totalChapters > 0 && novel.currentChapter != null
                  ? `${novel.currentChapter}/${novel.totalChapters}`
                  : (novel.currentChapter ?? '—');
                return (
                  <div key={novel.id} className="history-card">
                    <Link href={targetHref} className="card-cover-wrapper" aria-label={novel.title}>
                      <img
                        src={novel.cover}
                        alt={novel.title}
                        width={105}
                        height={145}
                        className="card-cover"
                        loading="lazy"
                      />
                      <span className="cover-overlay" aria-hidden="true">
                        <span className="play-read-btn"><Play size={18} fill="currentColor" /></span>
                      </span>
                    </Link>

                    <div className="card-info">
                      <div className="card-top">
                        {renderCategories(novel.category)}
                        <button
                          type="button"
                          className="delete-item-btn"
                          onClick={(e) => handleRemoveHistoryItem(novel.id, e)}
                          title={t('Xóa khỏi lịch sử')}
                          aria-label={t('Xóa khỏi lịch sử')}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>

                      <Link href={detailHref} className="card-title">
                        {novel.title}
                      </Link>

                      <p className="card-author">{t('Tác giả:')} {novel.author}</p>

                      <div className="progress-section">
                        <div className="progress-labels">
                          <span>{t('Tiến độ chương {0}', [chapterLabel])}</span>
                          <span>{novel.progress}%</span>
                        </div>
                        <div className="progress-bar-bg">
                          <div
                            className="progress-bar-fill"
                            style={{ width: novel.progress > 0 ? `${Math.max(novel.progress, 2)}%` : '0%' }}
                          />
                        </div>
                      </div>

                      <div className="card-footer">
                        <span className="read-time">
                          <Clock size={13} /> {formatTimeAgo(novel.lastReadAt)}
                        </span>

                        <Link href={targetHref} className="continue-btn">
                          <span>{t(novel.resumeHref ? 'Đọc tiếp' : 'Xem chi tiết')}</span>
                          <ChevronRight size={16} />
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : historyList.length > 0 && hasFilterQuery ? (
            <div className="empty-state">
              <h3>{t('Không tìm thấy truyện phù hợp')}</h3>
              <p>{t('Thử đổi từ khóa hoặc xóa bộ lọc để xem toàn bộ danh sách.')}</p>
              <div className="empty-state-actions">
                <button type="button" onClick={resetFilters} className="explore-btn">
                  {t('Xóa bộ lọc')}
                </button>
              </div>
            </div>
          ) : (
            <div className="empty-state">
              <h3>{t('Chưa có lịch sử đọc truyện')}</h3>
              <p>{t('Khám phá truyện để bắt đầu đọc.')}</p>
              <div className="empty-state-actions">
                <button type="button" onClick={handleRestoreDefault} className="explore-btn">
                  {t('Khám phá truyện')}
                </button>
                {accountId == null && (
                  <Link href="/auth?next=/library" className="explore-btn-secondary">
                    {t('Đăng nhập để đồng bộ')}
                  </Link>
                )}
              </div>
            </div>
          )
        )}

        {/* Tab 2: Tủ sách đã lưu */}
        {activeTab === 'bookmarks' && (
          pending && accountId != null ? (
            <LibrarySkeleton />
          ) : filteredBookmarks.length > 0 ? (
            <div className="history-grid">
              {filteredBookmarks.map((novel) => {
                const detailHref = novel.detailHref || `/novels/${novel.slug}`;
                const historyMatch = historyById.get(novel.id);
                const quickReadHref = historyMatch?.resumeHref || (novel.latestChapter > 0 ? `${detailHref}/chapters/1` : null);
                return (
                  <div key={novel.id} data-reading-status={novel.readingStatus ?? 'unknown'} className="history-card bookmark-card">
                    <Link href={detailHref} className="card-cover-wrapper" aria-label={novel.title}>
                      <img
                        src={novel.cover}
                        alt={novel.title}
                        width={105}
                        height={145}
                        className="card-cover"
                        loading="lazy"
                      />
                    </Link>

                    <div className="card-info">
                      <div className="card-top">
                        {renderCategories(novel.category)}
                        <button
                          type="button"
                          className="delete-item-btn"
                          onClick={(e) => handleRemoveBookmarkItem(novel.id, e)}
                          title={t('Bỏ lưu truyện')}
                          aria-label={t('Bỏ lưu truyện')}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>

                      <Link href={detailHref} className="card-title">
                        {novel.title}
                      </Link>

                      <p className="card-author">{t('Tác giả:')} {novel.author}</p>
                      <p className="latest-chap">{t('Mới nhất: Chương {0}', [novel.latestChapter])}</p>

                      <div className="bookmark-status-row">
                        <label htmlFor={`reading-status-${novel.id}`} className="bookmark-status-label">
                          {t('Trạng thái')}
                        </label>
                        <select
                          id={`reading-status-${novel.id}`}
                          className="bookmark-status-select"
                          aria-label={t('Trạng thái đọc')}
                          value={novel.readingStatus ?? 'unknown'}
                          disabled={updatingStatusId === novel.id}
                          onChange={(e) => handleStatusChange(novel.id, e.target.value)}
                        >
                          {novel.readingStatus == null && (
                            <option value="unknown">{t(READING_STATUS_LABELS.unknown)}</option>
                          )}
                          {READING_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {t(READING_STATUS_LABELS[status])}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="card-footer bookmark-footer bookmark-actions">
                        {quickReadHref && (
                          <Link href={quickReadHref} className="continue-btn">
                            <span>{t(historyMatch?.resumeHref ? 'Đọc tiếp' : 'Đọc ngay')}</span>
                            <ChevronRight size={16} />
                          </Link>
                        )}
                        <Link
                          href={detailHref}
                          className={quickReadHref ? 'continue-btn secondary-btn' : 'continue-btn full-width'}
                        >
                          <span>{t('Xem chi tiết')}</span>
                          {!quickReadHref && <ChevronRight size={16} />}
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : bookmarkList.length > 0 && hasFilterQuery ? (
            <div className="empty-state">
              <h3>{t('Không tìm thấy truyện phù hợp')}</h3>
              <p>{t('Thử đổi từ khóa hoặc xóa bộ lọc để xem toàn bộ danh sách.')}</p>
              <div className="empty-state-actions">
                <button type="button" onClick={resetFilters} className="explore-btn">
                  {t('Xóa bộ lọc')}
                </button>
              </div>
            </div>
          ) : (
            <div className="empty-state">
              <h3>{t('Tủ sách đang trống')}</h3>
              <p>
                {accountId == null
                  ? t('Đăng nhập để lưu và đồng bộ tủ sách trên mọi thiết bị.')
                  : t('Hãy lưu lại các bộ tiểu thuyết yêu thích.')}
              </p>
              <div className="empty-state-actions">
                {accountId == null ? (
                  <>
                    <Link href="/auth?next=/library" className="explore-btn">
                      {t('Đăng nhập')}
                    </Link>
                    <button type="button" onClick={handleRestoreDefault} className="explore-btn-secondary">
                      {t('Khám phá truyện')}
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={handleRestoreDefault} className="explore-btn">
                    {t('Khám phá truyện')}
                  </button>
                )}
              </div>
            </div>
          )
        )}

        {/* Tab 3: Trích đoạn (My Clippings) */}
        {activeTab === 'clippings' && (
          filteredClippings.length > 0 ? (
            <div className="clippings-section">
              <p className="clippings-caption">
                {t('Các đoạn tô sáng và ghi chú từ trình đọc được tổng hợp tại đây (lưu trên trình duyệt này).')}
              </p>
              <div className="clippings-list">
                {filteredClippings.map((item) => {
                  const compositeKey = `${item.storageKey}:${item.id}`;
                  const isEditing = editingClippingKey === compositeKey;
                  const titleLabel = item.novelTitle || t('Truyện #{0}', [item.novelId]);
                  const chapterLabel = item.chapterNumber
                    ? (item.chapterTitle ? t('Chương {0}: {1}', [item.chapterNumber, item.chapterTitle]) : t('Chương {0}', [item.chapterNumber]))
                    : (item.chapterTitle || t('Chương'));
                  return (
                    <article key={compositeKey} className="clipping-card">
                      <div className="clipping-header">
                        <div className="clipping-meta">
                          {item.novelSlug ? (
                            <Link href={`/novels/${item.novelSlug}`} className="clipping-novel-link">
                              {titleLabel}
                            </Link>
                          ) : (
                            <span className="clipping-novel-link">{titleLabel}</span>
                          )}
                          <span className="clipping-chapter-label">{chapterLabel}</span>
                        </div>
                        <button
                          type="button"
                          className="delete-item-btn"
                          title={t('Xóa clipping')}
                          aria-label={t('Xóa clipping')}
                          onClick={() => {
                            removeClipping(item.storageKey, item.id);
                            if (isEditing) setEditingClippingKey(null);
                            setNotice('Đã xóa clipping và highlight tương ứng.');
                          }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>

                      <blockquote className="clipping-quote">“{item.quote}”</blockquote>

                      {isEditing ? (
                        <form
                          className="clipping-note-form"
                          onSubmit={(event) => {
                            event.preventDefault();
                            updateClippingNote(item.storageKey, item.id, noteDraft.trim());
                            setEditingClippingKey(null);
                            setNotice('Đã lưu ghi chú vào My Clipping.');
                          }}
                        >
                          <label htmlFor={`clipping-note-${compositeKey}`} className="bookmark-status-label">
                            {t('Ghi chú cá nhân')}
                          </label>
                          <textarea
                            id={`clipping-note-${compositeKey}`}
                            rows={2}
                            maxLength={1000}
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            placeholder={t('Thêm ghi chú cho trích đoạn…')}
                          />
                          <div className="clipping-note-buttons">
                            <button type="submit" className="clipping-save-btn">{t('Lưu ghi chú')}</button>
                            <button
                              type="button"
                              className="clipping-cancel-btn"
                              onClick={() => setEditingClippingKey(null)}
                            >
                              {t('Hủy')}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="clipping-note-display">
                          {item.note ? (
                            <p className="clipping-note-text">{item.note}</p>
                          ) : (
                            <p className="clipping-note-empty">{t('Chưa có ghi chú cá nhân.')}</p>
                          )}
                          <div className="clipping-actions">
                            <button
                              type="button"
                              className="clipping-edit-btn"
                              onClick={() => {
                                setEditingClippingKey(compositeKey);
                                setNoteDraft(item.note);
                              }}
                            >
                              <Pencil size={14} />
                              <span>{t(item.note ? 'Sửa ghi chú' : 'Thêm ghi chú')}</span>
                            </button>
                            {item.jumpHref && (
                              <Link href={item.jumpHref} className="continue-btn">
                                <span>{t('Mở lại đoạn đọc')}</span>
                                <ChevronRight size={16} />
                              </Link>
                            )}
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          ) : clippings.length > 0 && hasFilterQuery ? (
            <div className="empty-state">
              <h3>{t('Không tìm thấy trích đoạn phù hợp')}</h3>
              <p>{t('Thử đổi từ khóa hoặc xóa bộ lọc để xem toàn bộ danh sách.')}</p>
              <div className="empty-state-actions">
                <button type="button" onClick={resetFilters} className="explore-btn">
                  {t('Xóa bộ lọc')}
                </button>
              </div>
            </div>
          ) : (
            <div className="empty-state">
              <h3>{t('Chưa có trích đoạn nào')}</h3>
              <p>{t('Khi đọc truyện, hãy bôi chọn đoạn văn và bấm Tô sáng để lưu trích đoạn vào đây.')}</p>
              <div className="empty-state-actions">
                <button type="button" onClick={handleRestoreDefault} className="explore-btn">
                  {t('Khám phá truyện')}
                </button>
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
}
