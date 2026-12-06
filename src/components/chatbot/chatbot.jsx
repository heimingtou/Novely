"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/components/i18n/LocaleProvider";
import Chatbotform from "./chatbotform";
import { Bot, MessageCircleCode, Minus, X } from "lucide-react";
import "./chatbot.css";
import Image from "next/image";
import chatbot from "../../../public/chatbot.png"
const initialChatHistory = [
  {
    id: 0,
    role: "ai",
    content:
      "Chào bạn! Mình có thể giúp bạn khám phá truyện mới hoặc tìm cuốn sách hợp với tâm trạng hôm nay. Bạn muốn tìm truyện nào?",
  },
];

export default function Chatbot() {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const [chatHistory, setChatHistory] = useState(initialChatHistory);
  const [interactionId, setInteractionId] = useState(null);
  const [isThinking, setIsThinking] = useState(false);
  const [requestError, setRequestError] = useState("");
  const messagesEndRef = useRef(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chatHistory, isThinking, requestError]);

  return (
    <aside className="novely-chatbot" aria-label={t("Trợ lý Novely")}>
      {isOpen && (
        <section className="chatbot-popup" aria-labelledby="chatbot-title">
          <header className="chatbot-header">
            <div className="chatbot-brand-icon"><Image src={chatbot} alt={t("Trợ lý Novely")} width={100} height={140} unoptimized className="object-cover rounded"/></div>
            <div className="chatbot-brand-copy">
              <h2 id="chatbot-title">NOVELY</h2>
              <span><i /> {t("Trợ lý đọc truyện")}</span>
            </div>
            <div className="chatbot-header-actions">
              <button type="button" aria-label={t("Thu nhỏ cửa sổ chat")} onClick={() => setIsOpen(false)}><Minus size={18} /></button>
              <button type="button" aria-label={t("Đóng cửa sổ chat")} onClick={() => setIsOpen(false)}><X size={18} /></button>
            </div>
          </header>

          <div className="chatbot-body" aria-live="polite">
            <div className="chatbot-messages">
              {chatHistory.map((item) => (
                <div
                  className={`chatbot-message chatbot-message-${item.role}`}
                  key={item.id}
                >
                  {item.role === "ai" && <Image  src={chatbot} alt="chatbot" width={30} height={30} unoptimized className="object-cover rounded"/>}
                  {item.role === "ai" ? (
                    <div className="chatbot-message-content">
                      <p>{item.content}</p>
                      {item.sources?.length > 0 && (
                        <div className="chatbot-sources">
                          <span>{t("Truyện trong thư viện")}</span>
                          {item.sources.map((source, index) => (
                            <a href={source.href} key={`${source.href}-${source.chapterNumber || index}`}>
                              <strong>{source.title}</strong>
                              {source.chapterNumber ? (
                                <small>{source.chapterTitle || `Chương ${source.chapterNumber}`}</small>
                              ) : (
                                <small>{[source.author, ...(source.genres || [])].filter(Boolean).join(" · ")}</small>
                              )}
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : <p>{item.content}</p>}
                </div>
              ))}
              {isThinking && (
                <div className="chatbot-message chatbot-message-ai chatbot-thinking" role="status">
                  <Image  src={chatbot} width={50}  alt="chatbot" height={50} unoptimized className="object-cover rounded"/>
                  <p><span className="chatbot-thinking-dots"><i /><i /><i /></span> Novely đang soạn câu trả lời...</p>
                </div>
              )}
              {requestError && <p className="chatbot-inline-error" role="alert">{requestError}</p>}
              <div ref={messagesEndRef} />
            </div>
          </div>
          <Chatbotform
            setChatHistory={setChatHistory}
            interactionId={interactionId}
            setInteractionId={setInteractionId}
            setIsThinking={setIsThinking}
            setRequestError={setRequestError}
          />
        </section>
      )}
      {!isOpen && (
        <button
          type="button"
          className="chatbot-launcher"
          aria-label={t("Mở trợ lý Novely")}
          aria-expanded={isOpen}
          onClick={() => setIsOpen(true)}
        >
          <Image src={chatbot} alt={t("Trợ lý Novely")} width={80} height={80} unoptimized className="object-cover rounded"/>
        </button>
      )}
    </aside>
  );
}
