"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronLeft, ChevronRight, HeartIcon } from "lucide-react";
import "./HeroCarousel.css";

const AUTOPLAY_DELAY = 10000;

export default function HeroCarousel({ slides, locale }) {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (slides.length < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;

    const timer = window.setInterval(() => {
      setActiveIndex((index) => (index + 1) % slides.length);
    }, AUTOPLAY_DELAY);

    return () => window.clearInterval(timer);
  }, [slides.length]);

  if (!slides.length) return null;

  const isEnglish = locale === "en";
  const slide = slides[activeIndex];
  const move = (offset) => {
    setActiveIndex((index) => (index + offset + slides.length) % slides.length);
  };

  return (
    <section className="home-hero" aria-roledescription="carousel" aria-label={isEnglish ? "Featured stories" : "Truyện nổi bật"}>
      <div className="home-hero__slides ">

        {slides.map((item, index) => (
          <div
            className={`home-hero__slide home-hero__slide--torn${index === activeIndex ? " is-active" : ""}`}
            key={item.id}
            aria-hidden={index !== activeIndex}
          >
           <div className="home-hero__torn-frame">
            <Image
              className="home-hero__image"
              src={item.image}
              alt={item.title}
              fill
              sizes="(max-width: 760px) 62vw, (max-width: 1100px) 34vw, 420px"
              loading={index === 0 ? "eager" : "lazy"}
              fetchPriority={index === 0 ? "high" : "auto"}
            />
            </div>
          </div>
        ))}
      </div>

      <div className="home-hero__shade" aria-hidden="true" />
      <div className="home-hero__content" key={slide.id}>
        <span className="home-hero__eyebrow">{isEnglish ? "A STORY TO GET LOST IN" : "MỘT THẾ GIỚI ĐANG CHỜ BẠN"}</span>
        <h1 className="home-hero__title">{slide.title}</h1>
        {slide.description && (
          <p className="home-hero__description">{slide.description}</p>
        )}
        <div className="home-hero__meta">
          {slide.genres && <span className="home-hero__genre">{slide.genres}</span>}
          <span className="home-hero__likes"><HeartIcon size={16} aria-hidden="true" />{slide.likes}</span>
        </div>
        <div className="home-hero__actions">
          <Link className="home-hero__link" href={slide.href ?? `/novels/${slide.id}`}>
            {isEnglish ? "Start reading" : "Bắt đầu đọc"}
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
          {/* <Link className="home-hero__secondary" href="/search">
            {isEnglish ? "Explore the library" : "Khám phá thư viện"}
          </Link> */}
        </div>
      </div>

      {slides.length > 1 && (
        <>
          <button
            className="home-hero__arrow home-hero__arrow--previous"
            type="button"
            aria-label={isEnglish ? "Previous story" : "Truyện trước"}
            onClick={() => move(-1)}
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <button
            className="home-hero__arrow home-hero__arrow--next"
            type="button"
            aria-label={isEnglish ? "Next story" : "Truyện tiếp theo"}
            onClick={() => move(1)}
          >
            <ChevronRight aria-hidden="true" />
          </button>
          <div className="home-hero__pagination" aria-label={isEnglish ? "Choose a story" : "Chọn truyện"}>
            {slides.map((item, index) => (
              <button
                className={`home-hero__dot${index === activeIndex ? " is-active" : ""}`}
                key={item.id}
                type="button"
                aria-label={`${isEnglish ? "Story" : "Truyện"} ${index + 1}: ${item.title}`}
                aria-current={index === activeIndex ? "true" : undefined}
                onClick={() => setActiveIndex(index)}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
