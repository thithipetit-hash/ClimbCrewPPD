import React from "react";
import { createChatMessageLoader, startChatPolling } from "../lib/chat-message-loader.js";
import { API_BASE, apiFetch, apiUpload } from "../lib/api.js";
import { customAvatarSource } from "../lib/custom-avatar.js";
import { AVATAR_OPTIONS } from "../components/ProfileGecko.jsx";
import { pumpkinIndexForParticipant, pumpkinSpriteStyle } from "../lib/seasonal-avatar.js";
import "../styles/seasonal-pumpkin.css";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import "../styles/chat.css";

const EMOJIS = ["😀","😂","😊","😍","👍","👏","💪","🧗","🔥","🎉","❤️","🤔","😅","🙌","👋","✅","📸","🏆"];

export default function Chat({ myParticipantId, participants = [], canPin = false, octoberPumpkinSalt = null }) {
  const [messages, setMessages] = React.useState([]);
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState("");
  const [feedback, setFeedback] = React.useState("");
  const [refreshError, setRefreshError] = React.useState("");
  const [pollQuestion, setPollQuestion] = React.useState("");
  const [pollOptions, setPollOptions] = React.useState("Oui;Non");
  const [editingMessage, setEditingMessage] = React.useState(null);
  const [deleteCandidate, setDeleteCandidate] = React.useState(null);
  const [showEmoji, setShowEmoji] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [filter, setFilter] = React.useState("all");
  const [search, setSearch] = React.useState("");
  const [showMedia, setShowMedia] = React.useState(false);
  const [showPoll, setShowPoll] = React.useState(false);
  const [activeMessageId, setActiveMessageId] = React.useState(null);
  const [replyTo, setReplyTo] = React.useState(null);
  const [reactionDetails, setReactionDetails] = React.useState(null);
  const bottomRef = React.useRef(null);
  const fileRef = React.useRef(null);
  const composerWriteInFlight = React.useRef(false);
  const participantsById = React.useMemo(
    () => Object.fromEntries(participants.map((participant) => [String(participant.id), participant])),
    [participants],
  );

  const loadMessages = React.useMemo(() => createChatMessageLoader(async (signal, isCurrent) => {
    try {
      const data = await apiFetch("/chat/messages", { signal });
      signal.throwIfAborted();
      if (!isCurrent()) return;
      setMessages(Array.isArray(data) ? data : []);
      setRefreshError("");
    } catch (err) {
      setRefreshError(signal.aborted ? "Le chargement du chat a expir\u00e9. R\u00e9essayez." : String(err.message || err));
    }
  }), []);

  React.useEffect(() => startChatPolling(loadMessages, document, window), [loadMessages]);

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  function acknowledgeWrite(message) {
    setFeedback(message);
    void loadMessages({ refreshAfterCurrent: true });
  }

  async function submitComposerWrite(write, successMessage) {
    composerWriteInFlight.current = true;
    setSending(true);
    setError("");
    try {
      await write();
      setText("");
      acknowledgeWrite(successMessage);
    } catch (err) {
      setError(String(err.message || err));
    } finally {
      composerWriteInFlight.current = false;
      setSending(false);
    }
  }

  async function sendMessage(event) {
    event.preventDefault();
    const message = text.trim();
    if (!message || composerWriteInFlight.current) return;
    await submitComposerWrite(async () => {
      await apiFetch("/chat/messages", {
        method: "POST",
        body: JSON.stringify({ message, replyToId: replyTo?.id || null }),
      });
      setReplyTo((current) => current === replyTo ? null : current);
    }, "Message envoyé.");
  }

  async function shareFile(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    input.value = "";
    if (composerWriteInFlight.current) {
      setError("Un envoi est en cours. Sélectionnez de nouveau le fichier une fois l’envoi terminé.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("Fichier trop volumineux. Maximum 10 Mo.");
      return;
    }
    await submitComposerWrite(() => apiUpload("/chat/messages/attachment", file, {
      headers: { "X-Chat-Message": encodeURIComponent(text.trim()) },
    }), "Fichier partagé.");
  }

  async function toggleReaction(item, reaction) {
    const mine = (item.reactions || []).some((r) => String(r.participantId) === String(myParticipantId) && r.reaction === reaction);
    setError("");
    try {
      await apiFetch(`/chat/messages/${item.id}/reactions`, {
        method: mine ? "DELETE" : "POST",
        body: JSON.stringify({ reaction }),
      });
      const isRealisationKudo = reaction === "👍" && item.eventType === "realisation" && item.eventRef;
      acknowledgeWrite(
        isRealisationKudo
          ? (mine ? "Kudo retiré de la réalisation." : "Kudo enregistré sur la réalisation.")
          : (mine ? "Réaction retirée." : "Réaction ajoutée."),
      );
    } catch (err) {
      setError(String(err.message || err));
    }
  }

  function reactionGroups(item) {
    const groups = new Map();
    for (const reaction of item.reactions || []) {
      const key = reaction.reaction;
      const current = groups.get(key) || { reaction: key, count: 0, mine: false, participantIds: [] };
      current.count += 1;
      if (String(reaction.participantId) === String(myParticipantId)) current.mine = true;
      current.participantIds.push(String(reaction.participantId));
      groups.set(key, current);
    }
    return [...groups.values()];
  }

  function editMessage(item) {
    setEditingMessage({ id: item.id, message: item.message || "" });
  }

  async function saveEditedMessage() {
    const message = String(editingMessage?.message || "").trim();
    if (!editingMessage?.id || !message) return;
    setError("");
    try {
      await apiFetch(`/chat/messages/${editingMessage.id}`, {
        method: "PATCH",
        body: JSON.stringify({ message }),
      });
      setEditingMessage(null);
      acknowledgeWrite("Message modifié.");
    } catch (err) {
      setError(String(err.message || err));
    }
  }

  async function deleteMessage(item) {
    setDeleteCandidate(item);
  }

  async function confirmDeleteMessage() {
    if (!deleteCandidate?.id) return;
    setError("");
    try {
      await apiFetch(`/chat/messages/${deleteCandidate.id}`, { method: "DELETE" });
      setDeleteCandidate(null);
      acknowledgeWrite("Message supprimé.");
    } catch (err) {
      setError(String(err.message || err));
    }
  }

  async function togglePin(item) {
    if (!canPin) return;
    setError("");
    try {
      await apiFetch(`/chat/messages/${item.id}/pin`, {
        method: "POST",
        body: JSON.stringify({ pinned: !item.pinned }),
      });
      acknowledgeWrite(item.pinned ? "Message désépinglé." : "Message épinglé.");
    } catch (err) {
      setError(String(err.message || err));
    }
  }

  async function createPoll() {
    const question = pollQuestion.trim();
    const options = pollOptions.split(";").map((value) => value.trim()).filter(Boolean);
    if (!question || options.length < 2) {
      setError("Renseignez une question et au moins deux réponses séparées par des points-virgules.");
      return;
    }
    setError("");
    try {
      await apiFetch("/chat/polls", {
        method: "POST",
        body: JSON.stringify({ question, options }),
      });
      setPollQuestion("");
      setPollOptions("Oui;Non");
      setShowPoll(false);
      acknowledgeWrite("Sondage créé.");
    } catch (err) {
      setError(String(err.message || err));
    }
  }

  async function vote(item, optionId) {
    setError("");
    try {
      await apiFetch(`/chat/messages/${item.id}/poll-vote`, {
        method: "POST",
        body: JSON.stringify({ optionId }),
      });
      acknowledgeWrite("Vote enregistré.");
    } catch (err) {
      setError(String(err.message || err));
    }
  }
  const visibleMessages = messages.filter(item => {
    const q = search.trim().toLowerCase();
    const matchesSearch = !q || String(item.message || "").toLowerCase().includes(q) || displayName(item.participantId).toLowerCase().includes(q);
    const matchesFilter = filter === "all" || (filter === "media" ? Boolean(item.attachmentUrl) : item.eventType === filter);
    return matchesSearch && matchesFilter;
  });
  const mediaMessages = messages.filter(item => item.attachmentUrl);

  function displayName(participantId) {
    const participant = participantsById[String(participantId)];
    if (!participant) return "Grimpeur";
    return [participant.prenom, participant.nom].filter(Boolean).join(" ") || "Grimpeur";
  }

  function avatarSource(participantId) {
    const participant = participantsById[String(participantId)];
    if (!participant) return "";
    const custom = customAvatarSource(participant);
    if (custom) return custom;
    return AVATAR_OPTIONS.find((option) => option.id === participant.avatarId)?.image
      || AVATAR_OPTIONS[0]?.image
      || "";
  }

  function attachmentUrl(item) {
    return `${API_BASE}${item.attachmentUrl}`;
  }

  function renderAttachment(item) {
    if (!item.attachmentUrl) return null;
    const isImage = String(item.attachmentMimeType || "").startsWith("image/");
    if (isImage) {
      return (
        <a href={attachmentUrl(item)} target="_blank" rel="noreferrer" className="chat-image-link">
          <img className="chat-image" src={attachmentUrl(item)} alt={item.attachmentName || "Image partagée"} />
        </a>
      );
    }
    return (
      <a className="chat-file" href={attachmentUrl(item)} target="_blank" rel="noreferrer">
        <span aria-hidden="true">📎</span>
        <span>{item.attachmentName || "Fichier"}</span>
        {item.attachmentSize != null && <small>{Math.max(1, Math.round(item.attachmentSize / 1024))} Ko</small>}
      </a>
    );
  }

  return (
    <div className="card chat-page">
      <div className="card-header">
        <div>
          <h2 style={{ margin: 0 }}>Chat du club</h2>
          <div className="small">Messages, emoji, photos et fichiers entre les membres de ClimbCrew.</div>
        </div>
      </div>
      {error && <div className="muted-box" role="alert">{error}</div>}
      {refreshError && <div className="muted-box" role="alert">Actualisation du chat : {refreshError}</div>}
      {feedback && <div className="small success" role="status">{feedback}</div>}
      <div className="chat-toolbar">
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Rechercher…" aria-label="Rechercher dans le chat" />
        <select value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filtrer le chat">
          <option value="all">Tous</option><option value="realisation">Réalisations</option><option value="badge">Badges</option>
          <option value="session">Séances</option><option value="route">Voies</option><option value="poll">Sondages</option><option value="media">Médias</option>
        </select>
        <button type="button" onClick={() => setShowMedia(v => !v)}>🖼️ Médias</button>
        <button type="button" onClick={() => setShowPoll(true)}>📊 Sondage</button>
      </div>
      {showPoll && (
        <div className="muted-box chat-poll-editor">
          <label>Question<input value={pollQuestion} maxLength={500} onChange={(event) => setPollQuestion(event.target.value)} /></label>
          <label>Réponses, séparées par des points-virgules<input value={pollOptions} onChange={(event) => setPollOptions(event.target.value)} /></label>
          <div className="group"><button type="button" onClick={createPoll}>Créer</button><button type="button" onClick={() => setShowPoll(false)}>Annuler</button></div>
        </div>
      )}
      {showMedia && <div className="chat-gallery">{mediaMessages.map(item => <a key={item.id} href={attachmentUrl(item)} target="_blank" rel="noreferrer">{String(item.attachmentMimeType||"").startsWith("image/") ? <img src={attachmentUrl(item)} alt={item.attachmentName || "Média"} /> : <span>📎 {item.attachmentName}</span>}</a>)}</div>}
      <div className="chat-thread" aria-live="polite">
        {messages.length === 0 && <div className="muted-box">Aucun message. Lancez la conversation.</div>}
        {visibleMessages.map((item) => {
          const mine = String(item.participantId) === String(myParticipantId);
          return (
            <div className={mine ? "chat-row chat-row-mine" : "chat-row"} key={item.id}>
              {item.kind !== "system" && (
                octoberPumpkinSalt !== null && participantsById[String(item.participantId)] ? (
                  <span className="chat-avatar seasonal-pumpkin-avatar" style={pumpkinSpriteStyle(pumpkinIndexForParticipant(item.participantId, octoberPumpkinSalt))} aria-hidden="true" />
                ) : avatarSource(item.participantId) ? (
                  <img className="chat-avatar" src={avatarSource(item.participantId)} alt="" aria-hidden="true" />
                ) : null
              )}
              <div className={`${mine ? "chat-bubble chat-bubble-mine" : "chat-bubble"} ${item.kind === "system" ? "chat-bubble-system" : ""}`} role="button" tabIndex={0} aria-expanded={activeMessageId === item.id} onClick={() => setActiveMessageId((current) => current === item.id ? null : item.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setActiveMessageId((current) => current === item.id ? null : item.id); } }}>
                {!mine && <strong>{displayName(item.participantId)}</strong>}
                {item.replyTo && <div className="chat-reply-quote"><strong>{displayName(item.replyTo.participantId)}</strong><span>{item.replyTo.message || (item.replyTo.attachmentName ? `📎 ${item.replyTo.attachmentName}` : "Message")}</span></div>}
                {renderAttachment(item)}
                {item.pinned && <div className="chat-pinned">📌 Épinglé</div>}
                {item.message && <div className="chat-message-text">{item.message}</div>}
                {item.poll?.options && <div className="chat-poll">{item.poll.options.map(option => <button type="button" key={option.id} onClick={() => vote(item, option.id)}>{option.label} · {(option.votes || []).length}</button>)}</div>}
                {item.editedAt && <span className="small"> · modifié</span>}
                <div className="small">{new Date(item.createdAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</div>
                {reactionGroups(item).length > 0 && (
                  <div className="chat-reactions chat-reactions-display" onClick={(event) => event.stopPropagation()}>
                    {reactionGroups(item).map((group) => (
                      <button type="button" className={group.mine ? "chat-reaction active" : "chat-reaction"} key={group.reaction} onClick={() => setReactionDetails({ reaction: group.reaction, names: group.participantIds.map(displayName) })}>{group.reaction} {group.count}</button>
                    ))}
                  </div>
                )}
                {activeMessageId === item.id && (
                  <div className="chat-message-menu" onClick={(event) => event.stopPropagation()}>
                    <div className="chat-reaction-picker">
                      <button type="button" className="chat-reaction chat-kudo" onClick={() => toggleReaction(item, "👍")} aria-label="Ajouter un Kudo">👍 Kudo</button>
                      <select className="chat-reaction-select" aria-label="Ajouter un emoji" defaultValue="" onChange={(event) => { if (event.target.value) void toggleReaction(item, event.target.value); event.target.value = ""; }}>
                        <option value="">😊 Emoji</option>
                        {EMOJIS.filter((emoji) => emoji !== "👍").map((emoji) => <option value={emoji} key={emoji}>{emoji}</option>)}
                      </select>
                    </div>
                    <div className="chat-actions"><button type="button" onClick={() => { setReplyTo(item); setActiveMessageId(null); }}>↩️ Répondre</button>{canPin && <button type="button" onClick={() => togglePin(item)}>{item.pinned ? "Désépingler" : "📌 Épingler"}</button>}{mine && item.kind !== "system" && <><button type="button" onClick={() => editMessage(item)}>✏️ Modifier</button><button type="button" onClick={() => deleteMessage(item)}>🗑️ Supprimer</button></>}</div>
                    {editingMessage?.id === item.id && (
                      <div className="chat-edit-form">
                        <input value={editingMessage.message} maxLength={2000} onChange={(event) => setEditingMessage((current) => ({ ...current, message: event.target.value }))} aria-label="Modifier le message" />
                        <div className="group"><button type="button" onClick={() => void saveEditedMessage()}>Enregistrer</button><button type="button" onClick={() => setEditingMessage(null)}>Annuler</button></div>
                      </div>
                    )}

                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>
      {showEmoji && (
        <div className="chat-emoji-picker" aria-label="Choisir un emoji">
          {EMOJIS.map((emoji) => (
            <button type="button" key={emoji} disabled={sending} onClick={() => setText((value) => value + emoji)}>{emoji}</button>
          ))}
        </div>
      )}
      {reactionDetails && <div className="chat-reaction-details" role="dialog" aria-label="Détail des réactions"><strong>{reactionDetails.reaction} Réactions</strong><span>{reactionDetails.names.join(", ")}</span><button type="button" onClick={() => setReactionDetails(null)}>Fermer</button></div>}
      {replyTo && <div className="chat-reply-preview"><div><strong>Réponse à {displayName(replyTo.participantId)}</strong><span>{replyTo.message || (replyTo.attachmentName ? `📎 ${replyTo.attachmentName}` : "Message")}</span></div><button type="button" onClick={() => setReplyTo(null)} aria-label="Annuler la réponse">✕</button></div>}
      <ConfirmDialog
        open={Boolean(deleteCandidate)}
        title="Supprimer le message"
        message="Supprimer définitivement ce message ?"
        onConfirm={() => void confirmDeleteMessage()}
        onCancel={() => setDeleteCandidate(null)}
      />
      <form className="chat-composer" onSubmit={sendMessage}>
        <button type="button" className="chat-tool-button" disabled={sending} onClick={() => setShowEmoji((value) => !value)} aria-label="Emoji">😊</button>
        <button
          type="button"
          className="chat-tool-button"
          onClick={() => {
            if (!composerWriteInFlight.current) fileRef.current?.click();
          }}
          disabled={sending}
          aria-label="Partager une image ou un fichier"
        >📎</button>
        <input
          ref={fileRef}
          type="file"
          className="chat-file-input"
          onChange={shareFile}
          aria-label="Choisir une image ou un fichier"
        />
        <input
          value={text}
          readOnly={sending}
          onChange={(event) => setText(event.target.value)}
          maxLength={2000}
          placeholder="Message"
          aria-label="Message"
        />
        <button type="submit" className="button" disabled={!text.trim() || sending}>{sending ? "…" : "Envoyer"}</button>
      </form>
    </div>
  );
}
