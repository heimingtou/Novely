"use client";

import { Send } from "lucide-react";
import { useState } from "react";

export default function Chatbotform({
  setChatHistory,
  interactionId,
  setInteractionId,
  setIsThinking,
  setRequestError,
}) {
  const [message, setMessage] = useState("");
  const [isSending, setIsSending] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    const question = message.trim();
    if (!question || isSending) return;

    setMessage("");
    setRequestError("");
    setIsSending(true);
    setIsThinking(true);
    setChatHistory((current) => [...current, { id: crypto.randomUUID(), role: "user", content: question }]);

    try {
      const response = await fetch("/api/chatbot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: question, interactionId }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Chưa thể kết nối với Novely AI. Vui lòng thử lại.");
      if (typeof result.reply !== "string" || !result.reply.trim()) {
        throw new Error("Novely AI chưa trả về câu trả lời. Vui lòng thử lại.");
      }

      setInteractionId(result.interactionId || null);
      setChatHistory((current) => [...current, {
        id: crypto.randomUUID(),
        role: "ai",
        content: result.reply,
        sources: Array.isArray(result.sources) ? result.sources : [],
      }]);
      setIsThinking(false);
    } catch (requestError) {
      setRequestError(requestError.message || "Đã xảy ra lỗi khi gửi tin nhắn.");
      setIsThinking(false);
    } finally {
      setIsSending(false);
    }
  }

  return (
    <form className="chatbot-composer" onSubmit={handleSubmit}>
      <label className="chatbot-input-wrap">
        <span className="sr-only">Nhập tin nhắn</span>
        <input
          type="text"
          name="message"
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          placeholder="Nhắn cho Novely..."
          maxLength={2000}
          disabled={isSending}
        />
        <button type="submit" aria-label="Gửi tin nhắn" disabled={!message.trim() || isSending}>
          <Send size={17} />
        </button>
      </label>
      <p>Novely AI có thể đưa ra gợi ý chưa chính xác.</p>
    </form>
  );
}
