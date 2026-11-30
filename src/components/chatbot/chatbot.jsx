"use client";

import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Bot,
  MessageCircleCode,
  Minus,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import "./chatbot.css";

const suggestions = [
  "Gợi ý truyện theo tâm trạng của mình",
  "Tìm truyện fantasy dễ đọc",
  "Giúp mình tìm một cuốn truyện",
];

export default function Chatbot() {
  const [isOpen, setIsOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState([]);

  function sendMessage(event) {
    event.preventDefault();
    const content = message.trim();
    if (!content) return;
    setMessages((current) => [...current, { id: Date.now(), content }]);
    setMessage("");
  }

  function chooseSuggestion(suggestion) {
    setMessages((current) => [...current, { id: Date.now(), content: suggestion }]);
  }

  return (
    <aside className="novely-chatbot" aria-label="Trợ lý Novely">
      {isOpen && (
        <section className="chatbot-popup" aria-labelledby="chatbot-title">
          <header className="chatbot-header">
            <div className="chatbot-brand-icon"><MessageCircleCode size={22} /></div>
            <div className="chatbot-brand-copy">
              <h2 id="chatbot-title">NOVELY</h2>
              <span><i /> Trợ lý đọc truyện</span>
            </div>
            <div className="chatbot-header-actions">
              <button type="button" aria-label="Thu nhỏ cửa sổ chat" onClick={() => setIsOpen(false)}><Minus size={18} /></button>
              <button type="button" aria-label="Đóng cửa sổ chat" onClick={() => setIsOpen(false)}><X size={18} /></button>
            </div>
          </header>

          <div className="chatbot-body" aria-live="polite">
            <div className="chatbot-welcome">
              <span className="chatbot-welcome-icon"><Sparkles size={19} /></span>
              <p className="chatbot-eyebrow">CHÀO BẠN, ĐỘC GIẢ!</p>
              <h3>Cùng tìm câu chuyện tiếp theo nhé.</h3>
              <p>Mình có thể giúp bạn khám phá truyện mới hoặc tìm cuốn sách hợp với tâm trạng hôm nay.</p>
            </div>

            {messages.length === 0 ? (
              <div className="chatbot-suggestions">
                <span>BẠN CÓ THỂ HỎI</span>
                {suggestions.map((suggestion) => (
                  <button type="button" key={suggestion} onClick={() => chooseSuggestion(suggestion)}>
                    <BookOpen size={15} /> {suggestion} <ArrowUp size={14} />
                  </button>
                ))}
              </div>
            ) : (
              <div className="chatbot-messages">
                {messages.map((item) => <p className="chatbot-user-message" key={item.id}>{item.content}</p>)}
                <div className="chatbot-assistant-message"><Bot size={16} /><p>Mình đã nhận được câu hỏi! Tính năng tư vấn truyện sẽ sớm có mặt. Bạn có thể khám phá thư viện Novely trong lúc chờ nhé.</p></div>
              </div>
            )}
          </div>

          <form className="chatbot-composer" onSubmit={sendMessage}>
            <label className="chatbot-input-wrap">
              <span className="sr-only">Nhập tin nhắn</span>
              <input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Nhắn cho Novely..." />
              <button type="submit" aria-label="Gửi tin nhắn" disabled={!message.trim()}><Send size={17} /></button>
            </label>
            <p>Novely AI có thể đưa ra gợi ý chưa chính xác.</p>
          </form>
        </section>
      )}
        {!isOpen&&(
            <button
        type="button"
        className={`chatbot-launcher${isOpen ? " is-open" : ""}`}
        aria-label={isOpen ? "Đóng trợ lý Novely" : "Mở trợ lý Novely"}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
      >
        {isOpen ? <ArrowDown size={22} /> : <><MessageCircleCode size={23} /><span>Hỏi Novely</span></>}
      </button>
        )}
      
    </aside>
  );
}
