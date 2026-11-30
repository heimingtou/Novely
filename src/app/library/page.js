'use client';

import { useState } from 'react';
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
  BookMarked
} from 'lucide-react';
import './lib.css';

export default function LibraryPage() {
  const { user } = useSession();
  return <AccountLibrary key={user?.id ?? 'guest'} accountId={user?.id ?? null} />;
}
function AccountLibrary({ accountId }) {
  const { locale, t } = useI18n();
  const [activeTab, setActiveTab] = useState('history'); // 'history' | 'bookmarks'
  const { historyList, bookmarkList, pending, error, remove, clear } = useLibrary(accountId);
  const [searchTerm, setSearchTerm] = useState('');
  const { theme } = useSiteTheme();
  const isDarkMode = theme === 'dark';
  const router = useRouter();
  const handleClearHistory = () => { if (confirm(t('Bạn có chắc muốn xóa lịch sử?'))) clear(); };
  const handleRemoveHistoryItem = (id, event) => { event.preventDefault(); event.stopPropagation(); remove(id, true); };
  const handleRemoveBookmarkItem = (id, event) => { event.preventDefault(); event.stopPropagation(); remove(id, false); };
  const handleRestoreDefault = () => router.push('/');

  const formatTimeAgo = (dateString) => {
    const diff = Math.floor((new Date() - new Date(dateString)) / 1000);
    if (diff < 60) return t('Vừa xong');
    const relativeTime = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    if (diff < 3600) return relativeTime.format(-Math.floor(diff / 60), 'minute');
    if (diff < 86400) return relativeTime.format(-Math.floor(diff / 3600), 'hour');
    return relativeTime.format(-Math.floor(diff / 86400), 'day');
  };

  const filteredHistory = historyList.filter(item =>
    item.title?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    item.author?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const filteredBookmarks = bookmarkList.filter(item =>
    item.title?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    item.author?.toLowerCase().includes(searchTerm.toLowerCase())
  );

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
              <p className="library-subtitle">{(error && t(error)) || (pending ? t('Đang tải…') : accountId == null ? t('Dữ liệu local trên thiết bị này') : t('Dữ liệu thư viện tài khoản'))}</p>
            </div>
          </div>

          <div className="library-search-box">
            <Search size={18} className="search-icon" />
            <input
              type="text"
              aria-label={t('Tìm kiếm')}
              placeholder={t('Tìm kiếm truyện trong thư viện...')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        {/* Thanh chuyển đổi Tab */}
        <div className="library-tabs-bar">
          <div className="library-tabs">
            <button
              className={`lib-tab ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => setActiveTab('history')}
            >
              <Clock size={17} />
              <span>{t('Đã đọc gần đây')}</span>
              <span className="tab-count">{historyList.length}</span>
            </button>

            <button
              className={`lib-tab ${activeTab === 'bookmarks' ? 'active' : ''}`}
              onClick={() => setActiveTab('bookmarks')}
            >
              <BookMarked size={17} />
              <span>{t('Tủ sách đã lưu')}</span>
              <span className="tab-count">{bookmarkList.length}</span>
            </button>
          </div>

          {activeTab === 'history' && historyList.length > 0 && (
            <button className="clear-history-btn" onClick={handleClearHistory}>
              <Trash2 size={16} />
              <span>{t('Xóa lịch sử')}</span>
            </button>
          )}
        </div>

        {/* Danh sách Đã đọc gần đây */}
        {activeTab === 'history' ? (
          filteredHistory.length > 0 ? (
            <div className="history-grid">
              {filteredHistory.map((novel) => (
                <div key={novel.id} className="history-card">
                  <div className="card-cover-wrapper">
                    <img 
                      src={novel.cover} 
                      alt={novel.title} 
                      className="card-cover" 
                      loading="lazy"
                    />
                  </div>

                  <div className="card-info">
                    <div className="card-top">
                      <span className="card-category">{t(novel.category)}</span>
                      <button 
                        className="delete-item-btn" 
                        onClick={(e) => handleRemoveHistoryItem(novel.id, e)}
                        title={t('Xóa khỏi lịch sử')}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>

                    <Link href={novel.detailHref || `/novels/${novel.slug}`} className="card-title">
                      {novel.title}
                    </Link>

                    <p className="card-author">{t('Tác giả:')} {novel.author}</p>

                    <div className="progress-section">
                      <div className="progress-labels">
                        <span>{t('Tiến độ chương {0}', [novel.currentChapter ?? '—'])}</span>
                        <span>{novel.progress}%</span>
                      </div>
                      <div className="progress-bar-bg">
                        <div 
                          className="progress-bar-fill" 
                          style={{ width: `${Math.max(novel.progress, 5)}%` }}
                        ></div>
                      </div>
                    </div>

                    <div className="card-footer">
                      <span className="read-time">
                        <Clock size={13} /> {formatTimeAgo(novel.lastReadAt)}
                      </span>

                      <Link 
                        href={novel.resumeHref || novel.detailHref || `/novels/${novel.slug}`}
                        className="continue-btn"
                      >
                        <span>{t(novel.resumeHref ? 'Đọc tiếp' : 'Xem chi tiết')}</span>
                        <ChevronRight size={16} />
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <h3>{t('Chưa có lịch sử đọc truyện')}</h3>
              <p>{t('Khám phá truyện để bắt đầu đọc.')}</p>
              <button onClick={handleRestoreDefault} className="explore-btn">
                {t('Khám phá truyện')}
              </button>
            </div>
          )
        ) : (
          /* Danh sách Tủ sách đã lưu */
          filteredBookmarks.length > 0 ? (
            <div className="history-grid">
              {filteredBookmarks.map((novel) => (
                <div key={novel.id} data-reading-status={novel.readingStatus ?? "unknown"} className="history-card bookmark-card">
                  <div className="card-cover-wrapper">
                    <img 
                      src={novel.cover} 
                      alt={novel.title} 
                      className="card-cover" 
                      loading="lazy"
                    />
                  </div>

                  <div className="card-info">
                    <div className="card-top">
                      <span className="card-category">{t(novel.category)}</span>
                      <button 
                        className="delete-item-btn" 
                        onClick={(e) => handleRemoveBookmarkItem(novel.id, e)}
                        title={t('Bỏ lưu truyện')}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>

                    <Link href={novel.detailHref || `/novels/${novel.slug}`} className="card-title">
                      {novel.title}
                    </Link>

                    <p className="card-author">{t('Tác giả:')} {novel.author}</p>
                    <p className="latest-chap">{t('Mới nhất: Chương {0}', [novel.latestChapter])}</p>

                    <div className="card-footer bookmark-footer">
                      <Link 
                        href={novel.detailHref || `/novels/${novel.slug}`}
                        className="continue-btn full-width"
                      >
                        <span>{t('Xem chi tiết')}</span>
                        <ChevronRight size={16} />
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <h3>{t('Tủ sách đang trống')}</h3>
              <p>{t('Hãy lưu lại các bộ tiểu thuyết yêu thích.')}</p>
              <button onClick={handleRestoreDefault} className="explore-btn">
                {t('Tạo lại dữ liệu mẫu')}
              </button>
            </div>
          )
        )}
      </div>
    </div>
  );
}
