'use client';

import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import {
  X, Send, MessageSquare, AtSign, Loader2, AlertCircle, Users
} from 'lucide-react';

interface TeamMember {
  id: string;
  full_name: string | null;
  role: string | null;
}

interface TeamMessage {
  id: string;
  company_id: string;
  sender_id: string;
  sender_name: string;
  sender_role: string;
  content: string;
  mentioned_user_ids: string[];
  created_at: string;
}

interface TeamChatDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  companyId: string;
  currentUserId: string;
  currentUserName: string;
  currentUserRole: string;
  onUnreadChange?: (inc: number) => void;
}

export default function TeamChatDrawer({
  isOpen,
  onClose,
  companyId,
  currentUserId,
  currentUserName,
  currentUserRole,
  onUnreadChange,
}: TeamChatDrawerProps) {
  const [messages, setMessages] = useState<TeamMessage[]>([]);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // @Mention autocomplete state
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [selectedMentions, setSelectedMentions] = useState<{ id: string; name: string }[]>([]);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const isOpenRef = useRef(isOpen);

  useEffect(() => {
    isOpenRef.current = isOpen;
    if (isOpen) {
      onUnreadChange?.(0);
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    }
  }, [isOpen, onUnreadChange]);

  // Load workspace teammates & message history + subscribe to Realtime
  useEffect(() => {
    if (!companyId) return;

    let isMounted = true;

    const loadInitialData = async () => {
      setLoading(true);
      setErrorMsg(null);

      const [{ data: teamData }, { data: msgData, error: msgError }] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, full_name, role')
          .eq('company_id', companyId),
        supabase
          .from('team_messages')
          .select('*')
          .eq('company_id', companyId)
          .order('created_at', { ascending: true })
          .limit(150),
      ]);

      if (!isMounted) return;

      if (teamData) setMembers(teamData);
      if (msgError) {
        setErrorMsg(`Could not load chat history: ${msgError.message}`);
      } else if (msgData) {
        setMessages(msgData as TeamMessage[]);
      }
      setLoading(false);
    };

    loadInitialData();

    const channel = supabase
      .channel(`team-chat-${companyId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'team_messages',
          filter: `company_id=eq.${companyId}`,
        },
        (payload) => {
          const incoming = payload.new as TeamMessage;
          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            return [...prev, incoming];
          });

          if (!isOpenRef.current && incoming.sender_id !== currentUserId) {
            onUnreadChange?.(1);
          }
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(channel);
    };
  }, [companyId, currentUserId, onUnreadChange]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setNewMessage(val);

    const cursorPos = e.target.selectionStart ?? val.length;
    const textBeforeCursor = val.slice(0, cursorPos);
    const atMatch = textBeforeCursor.match(/(?:^|\s)@([a-zA-Z0-9_' ]*)$/);

    if (atMatch) {
      setMentionQuery(atMatch[1].toLowerCase());
    } else {
      setMentionQuery(null);
    }
  };

  const handleSelectMention = (member: TeamMember) => {
    const displayName = member.full_name || 'Teammate';
    const textarea = inputRef.current;
    const cursorPos = textarea?.selectionStart ?? newMessage.length;
    const textBeforeCursor = newMessage.slice(0, cursorPos);
    const textAfterCursor = newMessage.slice(cursorPos);

    const replacedBefore = textBeforeCursor.replace(
      /(?:^|\s)@([a-zA-Z0-9_' ]*)$/,
      (match) => `${match.startsWith(' ') ? ' ' : ''}@${displayName} `
    );

    setNewMessage(replacedBefore + textAfterCursor);
    setMentionQuery(null);
    setSelectedMentions((prev) =>
      prev.some((m) => m.id === member.id) ? prev : [...prev, { id: member.id, name: displayName }]
    );

    setTimeout(() => textarea?.focus(), 0);
  };

  const handleQuickTag = (tagLabel: string, memberId?: string) => {
    setNewMessage((prev) => {
      const spacer = prev && !prev.endsWith(' ') ? ' ' : '';
      return `${prev}${spacer}@${tagLabel} `;
    });

    if (memberId) {
      setSelectedMentions((prev) =>
        prev.some((m) => m.id === memberId) ? prev : [...prev, { id: memberId, name: tagLabel }]
      );
    }
    setMentionQuery(null);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = newMessage.trim();
    if (!trimmed || sending) return;

    if (!companyId || !currentUserId) {
      setErrorMsg('Missing workspace or user session. Please refresh the page.');
      return;
    }

    setSending(true);
    setErrorMsg(null);

    try {
      const isAllTeamTagged = /@All Team\b/i.test(trimmed);
      const mentionedUserIds = isAllTeamTagged
        ? members.filter((m) => m.id !== currentUserId).map((m) => m.id)
        : selectedMentions
            .filter((m) => trimmed.includes(`@${m.name}`))
            .map((m) => m.id);

      const { data: inserted, error } = await supabase
        .from('team_messages')
        .insert({
          company_id: companyId,
          sender_id: currentUserId,
          sender_name: currentUserName || 'Team Member',
          sender_role: currentUserRole || 'agent',
          content: trimmed,
          mentioned_user_ids: mentionedUserIds,
        })
        .select()
        .single();

      if (error) throw error;

      if (inserted) {
        setMessages((prev) =>
          prev.some((m) => m.id === inserted.id) ? prev : [...prev, inserted as TeamMessage]
        );
      }

      setNewMessage('');
      setSelectedMentions([]);
      setMentionQuery(null);
    } catch (err: any) {
      console.error('Team chat send error:', err);
      setErrorMsg(err?.message || 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const renderFormattedContent = (text: string) => {
    const parts = text.split(/(@[A-Za-z0-9_']+(?:\s[A-Za-z0-9_']+){0,2})/g);
    return parts.map((part, i) =>
      part.startsWith('@') ? (
        <span
          key={i}
          className="bg-amber-400/20 text-amber-200 font-semibold px-1.5 py-0.5 rounded"
        >
          {part}
        </span>
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      )
    );
  };

  if (!isOpen) return null;

  const filteredMembers =
    mentionQuery !== null
      ? members.filter(
          (m) =>
            m.id !== currentUserId &&
            (m.full_name || '').toLowerCase().includes(mentionQuery)
        )
      : [];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    >
      {/* Centered Large Square Popup Modal */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl h-[82vh] max-h-[720px] bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between bg-slate-900 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-600/20 border border-indigo-500/30 text-indigo-400">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-white">Team Lounge</h2>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  <Users className="w-3 h-3" /> {members.length} Member{members.length === 1 ? '' : 's'}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Type @ or tap a teammate below to tag them on a lead or task
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Quick-Tag Teammate Pills */}
        {members.length > 0 && (
          <div className="px-4 py-2.5 bg-slate-950/70 border-b border-slate-800 flex items-center gap-2 overflow-x-auto shrink-0">
            <button
              type="button"
              onClick={() => handleQuickTag('All Team')}
              className="px-2.5 py-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/30 text-indigo-300 text-xs font-semibold whitespace-nowrap transition"
            >
              @All Team
            </button>
            {members.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => handleQuickTag(m.full_name || 'Teammate', m.id)}
                className="px-2.5 py-1 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium whitespace-nowrap transition"
              >
                @{m.full_name || 'Teammate'}
              </button>
            ))}
          </div>
        )}

        {/* Visible Error Banner */}
        {errorMsg && (
          <div className="mx-4 mt-3 p-3 rounded-xl bg-rose-950/70 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2 shrink-0">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1">{errorMsg}</div>
            <button onClick={() => setErrorMsg(null)} className="text-rose-300 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5 bg-slate-950/40">
          {loading ? (
            <div className="h-full flex items-center justify-center text-slate-400 text-sm gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading team chat...
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 text-slate-500">
              <div className="p-3 rounded-2xl bg-indigo-600/15 border border-indigo-500/25 text-indigo-400 mb-3">
                <AtSign className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-slate-200">No messages yet</p>
              <p className="text-xs mt-1 max-w-sm text-slate-400">
                Start a conversation with your team or tap a teammate above to assign a follow-up on a claim.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isMe = msg.sender_id === currentUserId;
              const isMentioned = msg.mentioned_user_ids?.includes(currentUserId);

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-1.5 mb-1 px-1">
                    <span className="text-[11px] font-semibold text-slate-300">
                      {isMe ? 'You' : msg.sender_name}
                    </span>
                    <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                      {msg.sender_role}
                    </span>
                    <span className="text-[10px] text-slate-500">
                      {new Date(msg.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  <div
                    className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap break-words ${
                      isMe
                        ? 'bg-indigo-600 text-white rounded-br-sm'
                        : isMentioned
                        ? 'bg-amber-950/50 border border-amber-500/40 text-slate-100 rounded-bl-sm'
                        : 'bg-slate-800 text-slate-100 border border-slate-700/70 rounded-bl-sm'
                    }`}
                  >
                    {renderFormattedContent(msg.content)}
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Box + @Mention Picker */}
        <div className="p-3 sm:p-4 border-t border-slate-800 bg-slate-900 relative shrink-0">
          {mentionQuery !== null && filteredMembers.length > 0 && (
            <div className="absolute bottom-full left-4 right-4 mb-2 bg-slate-950 border border-slate-700 rounded-xl shadow-xl overflow-hidden z-10">
              <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 border-b border-slate-800">
                Tag a teammate
              </div>
              {filteredMembers.map((member) => (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => handleSelectMention(member)}
                  className="w-full px-3 py-2 text-left text-xs hover:bg-slate-800 flex items-center justify-between text-slate-200"
                >
                  <span className="font-medium">{member.full_name || 'Unnamed'}</span>
                  <span className="text-[10px] text-indigo-400 capitalize">{member.role}</span>
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleSendMessage} className="flex items-end gap-2">
            <button
              type="button"
              title="Mention a teammate"
              onClick={() => {
                setNewMessage((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}@`);
                setMentionQuery('');
                inputRef.current?.focus();
              }}
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0 transition"
            >
              <AtSign className="w-4 h-4" />
            </button>

            <textarea
              ref={inputRef}
              rows={1}
              value={newMessage}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              placeholder="Message team... (type @ to tag)"
              className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 resize-none max-h-28"
            />

            <button
              type="submit"
              disabled={sending || !newMessage.trim()}
              className="p-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white shrink-0 transition flex items-center justify-center"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}