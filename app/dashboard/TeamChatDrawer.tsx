'use client';

import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import {
  X, Send, MessageSquare, Users, AtSign, Loader2
} from 'lucide-react';

interface TeamChatDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  companyId: string;
  currentUserId: string;
  currentUserName: string;
  currentUserRole: string;
  onUnreadChange?: (count: number) => void;
}

interface TeamMember {
  id: string;
  displayName: string;
  email: string;
  role: string;
}

interface ChatMessage {
  id: string;
  company_id: string;
  sender_id: string;
  sender_name: string;
  sender_role: string;
  content: string;
  mentioned_user_ids: string[];
  created_at: string;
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
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [inputText, setInputText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  // @mention autocomplete state
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStartIndex, setMentionStartIndex] = useState<number>(-1);
  const [selectedMentionIdx, setSelectedMentionIdx] = useState(0);
  const [pendingMentions, setPendingMentions] = useState<Record<string, string>>({});

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const isOpenRef = useRef(isOpen);

  useEffect(() => {
    isOpenRef.current = isOpen;
    if (isOpen) {
      onUnreadChange?.(0);
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 80);
    }
  }, [isOpen]);

  // Load workspace members & message history + subscribe to Realtime
  useEffect(() => {
    if (!companyId) return;

    const loadChatData = async () => {
      setLoading(true);
      try {
        // 1. Fetch all members in this company workspace
        const { data: profileRows } = await supabase
          .from('profiles')
          .select('*')
          .eq('company_id', companyId);

        const mappedMembers: TeamMember[] = (profileRows || []).map((p: any) => {
          const fallbackName = p.email ? p.email.split('@')[0] : 'Team Member';
          return {
            id: p.id,
            displayName: (p.full_name || p.name || fallbackName).trim(),
            email: p.email || '',
            role: p.role || 'agent',
          };
        });
        setMembers(mappedMembers);

        // 2. Fetch recent workspace messages
        const { data: msgRows } = await supabase
          .from('team_messages')
          .select('*')
          .eq('company_id', companyId)
          .order('created_at', { ascending: true })
          .limit(150);

        setMessages(msgRows || []);
      } catch (err) {
        console.error('Failed to load team chat:', err);
      } finally {
        setLoading(false);
        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
        }, 100);
      }
    };

    loadChatData();

    // 3. Subscribe to live inserts for this company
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
          const incoming = payload.new as ChatMessage;
          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            return [...prev, incoming];
          });

          if (isOpenRef.current) {
            setTimeout(() => {
              messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
            }, 60);
          } else if (incoming.sender_id !== currentUserId) {
            onUnreadChange?.(1);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [companyId, currentUserId]);

  // Build filtered @mention candidates (includes @All Team + workspace members)
  const mentionOptions: TeamMember[] = React.useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();

    const allTeamOption: TeamMember = {
      id: 'ALL_TEAM',
      displayName: 'All Team',
      email: 'Notify everyone in workspace',
      role: 'group',
    };

    const combined = [allTeamOption, ...members];
    return combined.filter(
      (m) =>
        m.displayName.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q)
    );
  }, [mentionQuery, members]);

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    const cursorPos = e.target.selectionStart ?? val.length;
    setInputText(val);

    // Detect active @mention before cursor
    const textBeforeCursor = val.slice(0, cursorPos);
    const match = textBeforeCursor.match(/(?:^|\s)@([^\s@]*)$/);

    if (match) {
      const query = match[1];
      const atPos = textBeforeCursor.lastIndexOf('@');
      setMentionQuery(query);
      setMentionStartIndex(atPos);
      setSelectedMentionIdx(0);
    } else {
      setMentionQuery(null);
      setMentionStartIndex(-1);
    }
  };

  const insertMention = (member: TeamMember) => {
    if (mentionStartIndex < 0) return;
    const textarea = textareaRef.current;
    const cursorPos = textarea?.selectionStart ?? inputText.length;

    const before = inputText.slice(0, mentionStartIndex);
    const after = inputText.slice(cursorPos);
    const tagText = `@${member.displayName} `;
    const updatedText = `${before}${tagText}${after}`;

    setInputText(updatedText);
    setPendingMentions((prev) => ({
      ...prev,
      [member.displayName]: member.id,
    }));
    setMentionQuery(null);
    setMentionStartIndex(-1);

    setTimeout(() => {
      if (textarea) {
        textarea.focus();
        const newPos = before.length + tagText.length;
        textarea.setSelectionRange(newPos, newPos);
      }
    }, 0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && mentionOptions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedMentionIdx((prev) => (prev + 1) % mentionOptions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedMentionIdx((prev) =>
          (prev - 1 + mentionOptions.length) % mentionOptions.length
        );
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(mentionOptions[selectedMentionIdx]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMentionQuery(null);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed || sending) return;

    setSending(true);
    try {
      // Collect user IDs for any @mentions still present in the final message
      const resolvedMentionIds = new Set<string>();
      const lowerContent = trimmed.toLowerCase();

      if (lowerContent.includes('@all team')) {
        members.forEach((m) => resolvedMentionIds.add(m.id));
      }

      members.forEach((m) => {
        if (lowerContent.includes(`@${m.displayName.toLowerCase()}`)) {
          resolvedMentionIds.add(m.id);
        }
      });

      Object.entries(pendingMentions).forEach(([name, id]) => {
        if (id !== 'ALL_TEAM' && lowerContent.includes(`@${name.toLowerCase()}`)) {
          resolvedMentionIds.add(id);
        }
      });

      const { data: inserted, error } = await supabase
        .from('team_messages')
        .insert({
          company_id: companyId,
          sender_id: currentUserId,
          sender_name: currentUserName || 'Team Member',
          sender_role: currentUserRole || 'agent',
          content: trimmed,
          mentioned_user_ids: Array.from(resolvedMentionIds),
        })
        .select()
        .single();

      if (error) throw error;

      if (inserted) {
        setMessages((prev) =>
          prev.some((m) => m.id === inserted.id) ? prev : [...prev, inserted]
        );
      }

      setInputText('');
      setPendingMentions({});
      setMentionQuery(null);
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } catch (err) {
      console.error('Error sending team message:', err);
    } finally {
      setSending(false);
    }
  };

  // Highlight @mentions inside message text
  const renderFormattedContent = (text: string) => {
    const knownNames = ['All Team', ...members.map((m) => m.displayName)]
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);

    if (knownNames.length === 0) return text;

    const escaped = knownNames.map((n) =>
      n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    );
    const regex = new RegExp(`(@(?:${escaped.join('|')}))`, 'gi');
    const parts = text.split(regex);

    return parts.map((part, idx) => {
      if (part.startsWith('@')) {
        return (
          <span
            key={idx}
            className="inline-block bg-indigo-500/25 text-indigo-200 border border-indigo-400/30 px-1.5 py-0.2 rounded font-semibold"
          >
            {part}
          </span>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  const getRoleBadgeStyle = (role: string) => {
    switch (role?.toLowerCase()) {
      case 'owner':
        return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
      case 'admin':
        return 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30';
      case 'manager':
        return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30';
      default:
        return 'bg-slate-800 text-slate-300 border-slate-700';
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="bg-slate-900 border-l border-slate-800 w-full max-w-lg h-full flex flex-col text-white shadow-2xl">

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                Team Lounge
                <span className="text-[11px] font-medium bg-emerald-500/15 text-emerald-400 border border-emerald-500/25 px-2 py-0.5 rounded-full">
                  {members.length} {members.length === 1 ? 'Member' : 'Members'}
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Type <span className="text-indigo-400 font-semibold">@</span> to tag a teammate on a deal or task
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Active Team Strip */}
        <div className="px-5 py-2.5 bg-slate-950/70 border-b border-slate-800/80 flex items-center gap-2 overflow-x-auto shrink-0">
          <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          {members.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                const spacer = inputText && !inputText.endsWith(' ') ? ' ' : '';
                setInputText((prev) => `${prev}${spacer}@${m.displayName} `);
                setPendingMentions((prev) => ({ ...prev, [m.displayName]: m.id }));
                textareaRef.current?.focus();
              }}
              className="text-[11px] bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 px-2.5 py-1 rounded-full shrink-0 transition"
              title={`Click to mention ${m.displayName}`}
            >
              @{m.displayName}
            </button>
          ))}
        </div>

        {/* Message Feed */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3.5">
          {loading ? (
            <div className="h-full flex items-center justify-center text-slate-400 text-sm gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading workspace chat...
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6">
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 mb-3">
                <AtSign className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-slate-200">No messages yet</p>
              <p className="text-xs text-slate-400 mt-1">
                Start a conversation with your team or type <span className="text-indigo-400 font-medium">@</span> to assign a follow-up on a claim.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isOwn = msg.sender_id === currentUserId;
              const isMentioned =
                !isOwn &&
                (msg.mentioned_user_ids?.includes(currentUserId) ||
                  msg.content.toLowerCase().includes('@all team'));

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-1.5 mb-1 px-1">
                    <span className="text-xs font-semibold text-slate-300">
                      {isOwn ? 'You' : msg.sender_name}
                    </span>
                    <span
                      className={`text-[10px] uppercase tracking-wider px-1.5 py-0.2 rounded border font-semibold ${getRoleBadgeStyle(
                        msg.sender_role
                      )}`}
                    >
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
                    className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                      isOwn
                        ? 'bg-indigo-600 text-white rounded-tr-sm'
                        : isMentioned
                        ? 'bg-amber-500/10 border border-amber-500/40 text-slate-100 rounded-tl-sm'
                        : 'bg-slate-950 border border-slate-800 text-slate-200 rounded-tl-sm'
                    }`}
                  >
                    {isMentioned && (
                      <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400 mb-1">
                        Tagged you
                      </div>
                    )}
                    {renderFormattedContent(msg.content)}
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Composer + @mention Popup */}
        <div className="p-4 border-t border-slate-800 bg-slate-950/90 relative shrink-0">
          {mentionQuery !== null && mentionOptions.length > 0 && (
            <div className="absolute bottom-full left-4 right-4 mb-2 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden z-20 max-h-56 overflow-y-auto">
              <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 border-b border-slate-800 bg-slate-950">
                Mention Team Member
              </div>
              {mentionOptions.map((member, idx) => (
                <button
                  key={member.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    insertMention(member);
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 text-left text-sm transition ${
                    idx === selectedMentionIdx
                      ? 'bg-indigo-600/25 text-white'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <div>
                    <p className="font-semibold text-white">@{member.displayName}</p>
                    <p className="text-[11px] text-slate-400">{member.email}</p>
                  </div>
                  <span
                    className={`text-[10px] uppercase px-2 py-0.5 rounded border font-semibold ${getRoleBadgeStyle(
                      member.role
                    )}`}
                  >
                    {member.role}
                  </span>
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleSendMessage} className="flex items-end gap-2">
            <textarea
              ref={textareaRef}
              rows={2}
              value={inputText}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              placeholder="Write a message or type @ to tag someone..."
              className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 resize-none"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || sending}
              className="p-3 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white rounded-xl transition shrink-0"
              title="Send message"
            >
              {sending ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Send className="w-5 h-5" />
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}