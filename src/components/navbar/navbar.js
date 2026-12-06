"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BellIcon, ChevronDown, LogIn, LogOut, MessageCircle, PencilSparkles, SearchIcon, Settings, ShoppingCartPlus, TextSearch, UserPen } from "lucide-react";
import { LanguageSwitcher, useI18n } from "@/components/i18n/LocaleProvider";
import { ThemeToggle } from "@/components/theme/SiteTheme";
import { useSession } from "@/components/auth/SessionProvider";
import logoLight from "../../../public/logo.png";
import logoDark from "../../../public/darklogo.png";
import avatar from "../../../public/avarta.jpg";
import "./navbar.css";

// Danh sách thể loại lấy từ database, truyền xuống từ app/layout.js.
export default function Navbar({ genres = [] }) {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const isSearchPage = pathname === "/search";
  const [open, setOpen] = useState(false);
  const [openGen, setOpenGen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileNotifOpen, setMobileNotifOpen] = useState(false);
  const { user, logout, pending: loggingOut } = useSession();
  const login = Boolean(user);
  const authHref = `/auth?next=${encodeURIComponent(pathname || "/")}`;
  const genreRef = useRef(null);
  const avatarRef = useRef(null);
  const notifRef = useRef(null);

  useEffect(() => {
    function closePopups(event) {
      if (genreRef.current && !genreRef.current.contains(event.target)) setOpenGen(false);
      if (avatarRef.current && !avatarRef.current.contains(event.target)) { setOpen(false); setMobileNotifOpen(false); }
      if (notifRef.current && !notifRef.current.contains(event.target)) setNotifOpen(false);
    }
    document.addEventListener("mousedown", closePopups);
    return () => document.removeEventListener("mousedown", closePopups);
  }, []);

  return (
    <nav className="site-navbar flex flex-row items-center text-xl text-foreground bg-card border-b border-border justify-around gap-3.5 w-full fixed top-0 right-0 left-0 ">
      <div className="imgContain w-26 md:w-36">
        <Link href="/">
          <Image src={logoLight} alt="logo" className="block dark:hidden" />
          <Image src={logoDark} alt="logo" className="hidden dark:block" />
        </Link>
      </div>

      <div className="flex flex-row justify-between gap-5 items-center w-[85%] mt-3 mb-3">
        <div className="navText flex flex-row justify-between items-center gap-[1rem] md:gap-[3rem]">
          <div className="relative" ref={genreRef}>
            <button type="button" className="flex flex-row items-center" aria-expanded={openGen} onClick={() => setOpenGen(!openGen)}>
              <span>{t("Điều hướng")}</span><ChevronDown />
            </button>
            {openGen && <div className="listGenre absolute left-0 top-15 w-[20.5rem] md:w-120 h-100 rounded-lg shadow-xl!">
              {genres.map((genre) => <Link key={genre.slug} href={`/novel/${genre.slug}`} className="btnGenre" title={t(genre.name)} onClick={() => setOpenGen(false)}>{t(genre.name)}</Link>)}
            </div>}
          </div>
          <Link href="/library">{t("Thư viện")}</Link>
          <Link href="/forum"  aria-label={t("Cộng đồng")} title={t("Cộng đồng Novely")}><span>{t("Forum")}</span></Link>
        </div>

        <div className="btn_Containt flex flex-row justify-around items-center w-[50%] gap-3 md:gap-12">
          <Link
            href="/search"
            className={`btn_searchbar-link${isSearchPage ? " is-search-page" : ""}`}
            aria-label={t("Tìm kiếm")}
          >
            <div className="btn_searchbar">
              <span>{t("Tìm kiếm câu truyện")}</span>
              <span className="btn_searchbar-action"><SearchIcon /></span>
            </div>
          </Link>
          <Link
            href="/search"
            className={`btn_search${isSearchPage ? " btn_search--on-search" : ""}`}
            aria-label={t("Tìm kiếm")}
            aria-current={isSearchPage ? "page" : undefined}
          >
            <TextSearch />
          </Link>
          <div className="max-md:hidden flex flex-row gap-[3rem] items-center ml-2 mr-2">
            <div
              className="relative flex items-center"
              ref={notifRef}
              onKeyDown={(event) => {
                if (event.key === "Escape") { setNotifOpen(false); event.currentTarget.querySelector("button")?.focus(); }
              }}
            >
              <button
                type="button"
                className="cursor-pointer flex items-center"
                aria-label={t("thông báo")}
                aria-expanded={notifOpen}
                onClick={() => { setNotifOpen(!notifOpen); setOpen(false); setOpenGen(false); }}
              >
                <BellIcon />
              </button>
              {notifOpen && (
                <div
                  role="status"
                  className="bg-card text-card-foreground border border-border rounded-lg shadow-xl p-4 w-72 absolute right-0 top-full mt-3 z-50 text-sm"
                >
                  <p className="font-semibold mb-1">{t("thông báo")}</p>
                  <p className="opacity-70 text-xs">{t("Chưa có thông báo mới.")}</p>
                </div>
              )}
            </div>
            {!login
              ? <Link href={authHref} className="btn_nav">{t("Đăng nhập")}</Link>:
              <Link href="/Writer" className="btn_nav flex flex-row" onClick={() => setOpen(false)}><PencilSparkles /><span>{t("writer")}</span></Link>
              }
          </div>

          <div className="avatar relative" ref={avatarRef} onKeyDown={(event) => {
            if (event.key === "Escape") { setOpen(false); event.currentTarget.querySelector("button")?.focus(); }
          }}>
            <button type="button" className="flex flex-row gap-1.5 items-center" aria-label={t("Menu tài khoản")} aria-expanded={open} aria-controls="account-menu" onClick={() => setOpen(!open)}>
              <span className="w-10 h-10 sm:w-12 sm:h-12 rounded-full overflow-hidden border border-border flex items-center justify-center cursor-pointer transition-transform active:scale-95">
                {user?.avatar
                  ? <Image src={user.avatar} alt={user.username} width={48} height={48} unoptimized className="h-full w-full object-cover" />
                  : <Image src={avatar} alt={user?.username || "avatar"} />}
              </span>
              <ChevronDown />
            </button>

            {open && <div id="account-menu" className="account-menu absolute right-0 top-full mt-2 p-3.5 gap-3 rounded-lg shadow-xl flex flex-col items-start">
              {login && <>
                <span className="text-sm">{user.username}</span>
                <button type="button" className="btn-avt w-full cursor-pointer" onClick={() => { setOpen(false); router.push(`/users/${user.id}`); }}><UserPen /><span>{t("profile")}</span></button>
                <hr className="w-full" />
                <Link href="/Writer" className="btn-avt block md:hidden" onClick={() => setOpen(false)}><PencilSparkles /><span>{t("writer")}</span></Link>
                <div className="block md:hidden w-full">
                  <button type="button" className="btn-avt" onClick={() => setMobileNotifOpen(!mobileNotifOpen)} aria-expanded={mobileNotifOpen}>
                    <BellIcon /><span>{t("thông báo")}</span>
                  </button>
                  {mobileNotifOpen && <p className="text-xs opacity-70 mt-1 pl-7" role="status">{t("Chưa có thông báo mới.")}</p>}
                </div>
                <hr className="w-full" />
              </>}

              <div className="flex items-center gap-2 text-xs font-semibold opacity-70 pt-1"><Settings size={16} /><span>{t("setting")}</span></div>
              <ThemeToggle />
              <LanguageSwitcher />
              <div className="block md:hidden">
                {!login
                  && <Link href={authHref} className="btn-avt flex items-center" onClick={() => setOpen(false)}><LogIn /><span>{t("Đăng nhập")}</span></Link>
                 }
              </div>
              {login && <button type="button" className="btn-avt" disabled={loggingOut} onClick={async () => { setOpen(false); await logout(); router.replace("/"); }}><LogOut/><span>{t("Đăng xuất")}</span></button>}
            </div>}
          </div>
        </div>
      </div>
    </nav>
  );
}
