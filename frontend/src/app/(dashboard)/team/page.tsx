"use client";

/**
 * Team — one place for everyone in the workspace (replaces the old
 * Agents + Sub Admins pages, which managed the same member list).
 * Live workload (online status, open chats) sits next to member
 * management (add, change role, remove). The API re-checks
 * members.manage on every call.
 */
import { useCallback, useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { MessageSquare, Plus, ShieldCheck, Trash2, UserCheck, Users } from "lucide-react";

import { Topbar } from "@/components/layout/topbar";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { extractErrorMessage, useAuth } from "@/context/auth-context";
import { api } from "@/lib/api";
import { roleHasPermission } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { inviteMemberSchema, type InviteMemberFormValues } from "@/lib/validation";
import type { AgentResponse } from "@/types/billing";
import type { WorkspaceMemberResponse } from "@/types/workspace";

const ROLES = [
  { name: "Agent", access: "Inbox and contacts — replies to customer chats", color: "bg-blue-100 text-blue-700" },
  { name: "Manager", access: "Agent access + campaigns, templates, chatbot, flows, analytics", color: "bg-violet-100 text-violet-700" },
  { name: "Admin", access: "Everything — settings, WhatsApp, AI, billing and team", color: "bg-amber-100 text-amber-700" },
] as const;

function lastSeen(iso: string | null): string {
  if (!iso) return "Never logged in";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "Seen just now";
  if (mins < 60) return `Seen ${mins} min ago`;
  if (mins < 60 * 24) return `Seen ${Math.round(mins / 60)} h ago`;
  return `Seen ${new Date(iso).toLocaleDateString("en-IN")}`;
}

export default function TeamPage() {
  const { activeWorkspace, user } = useAuth();
  const canManage = roleHasPermission(activeWorkspace?.role, "members.manage");

  const [members, setMembers] = useState<WorkspaceMemberResponse[]>([]);
  const [workload, setWorkload] = useState<AgentResponse[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<InviteMemberFormValues>({
    resolver: zodResolver(inviteMemberSchema),
    defaultValues: { role_name: "Agent" },
  });

  const load = useCallback(async () => {
    setError(null);
    try {
      const [mb, ag] = await Promise.all([
        api.get<WorkspaceMemberResponse[]>("/workspaces/current/members"),
        api.get<AgentResponse[]>("/agents").catch(() => ({ data: [] as AgentResponse[] })),
      ]);
      setMembers(mb.data);
      setWorkload(ag.data);
    } catch (err) {
      setError(extractErrorMessage(err, "Unable to load the team."));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canManage) load();
    else setIsLoading(false);
  }, [canManage, activeWorkspace?.id, load]);

  const onSubmit = async (values: InviteMemberFormValues) => {
    setModalError(null);
    try {
      await api.post("/workspaces/current/members", values);
      setSuccess(`${values.full_name} added as ${values.role_name}. Share the email and password with them so they can log in.`);
      reset({ role_name: "Agent" });
      setModalOpen(false);
      await load();
    } catch (err) {
      setModalError(extractErrorMessage(err, "Unable to add the member."));
    }
  };

  const changeRole = async (memberId: string, role_name: string) => {
    setError(null); setSuccess(null);
    try {
      await api.patch(`/workspaces/current/members/${memberId}`, { role_name });
      setSuccess(`Role changed to ${role_name}.`);
      await load();
    } catch (err) {
      setError(extractErrorMessage(err, "Unable to change the role."));
    }
  };

  const remove = async (memberId: string, name: string) => {
    if (!confirm(`Remove ${name} from this workspace? Their open chats stay in the inbox.`)) return;
    setError(null); setSuccess(null);
    try {
      await api.delete(`/workspaces/current/members/${memberId}`);
      setSuccess(`${name} removed.`);
      await load();
    } catch (err) {
      setError(extractErrorMessage(err, "Unable to remove the member."));
    }
  };

  if (!canManage) {
    return (
      <>
        <Topbar title="Team" />
        <div className="p-6">
          <Alert variant="destructive">You don&apos;t have permission to manage the team for this workspace.</Alert>
        </div>
      </>
    );
  }

  const openChats = (userId: string) => workload.find((w) => w.user_id === userId)?.open_conversations_assigned ?? 0;
  const online = members.filter((m) => m.is_online).length;
  const totalOpen = workload.reduce((n, w) => n + w.open_conversations_assigned, 0);
  const roleCount = (name: string) => members.filter((m) => m.role.name === name).length;

  return (
    <>
      <Topbar title="Team" />
      <div className="space-y-5 p-4 sm:p-6">
        {error && <Alert variant="destructive">{error}</Alert>}
        {success && <Alert variant="success">{success}</Alert>}

        {/* Stats */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { icon: Users, label: "Team members", value: members.length },
            { icon: UserCheck, label: "Online now", value: online },
            { icon: MessageSquare, label: "Open chats assigned", value: totalOpen },
            { icon: ShieldCheck, label: "Admins · Managers · Agents", value: `${roleCount("Admin")} · ${roleCount("Manager")} · ${roleCount("Agent")}` },
          ].map((s) => (
            <div key={s.label} className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <s.icon className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-xl font-bold">{s.value}</span>
                <span className="block truncate text-xs text-muted-foreground">{s.label}</span>
              </span>
            </div>
          ))}
        </div>

        {/* Members */}
        <div className="rounded-xl border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold">Members</h2>
              <p className="text-xs text-muted-foreground">Add people, set what they can access, and see who is handling chats.</p>
            </div>
            <Button size="sm" onClick={() => { setModalError(null); setModalOpen(true); }}>
              <Plus className="h-4 w-4" /> Add member
            </Button>
          </div>

          {isLoading ? (
            <p className="p-6 text-sm text-muted-foreground">Loading...</p>
          ) : members.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">No members yet — add your first agent.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Member</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Open chats</th>
                    <th className="px-4 py-3 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {members.map((m) => {
                    const isMe = !!user && m.user.email === user.email;
                    return (
                      <tr key={m.id}>
                        <td className="px-4 py-3">
                          <p className="font-medium">
                            {m.user.full_name}
                            {isMe && <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">You</span>}
                          </p>
                          <p className="text-xs text-muted-foreground">{m.user.email}</p>
                        </td>
                        <td className="px-4 py-3">
                          <Select
                            value={m.role.name}
                            onChange={(e) => changeRole(m.id, e.target.value)}
                            disabled={isMe}
                            title={isMe ? "You can't change your own role" : undefined}
                            className="h-8 w-32"
                          >
                            {ROLES.map((r) => <option key={r.name} value={r.name}>{r.name}</option>)}
                          </Select>
                        </td>
                        <td className="px-4 py-3">
                          <span className={cn("flex items-center gap-1.5 text-xs", m.is_online ? "text-green-600" : "text-muted-foreground")}>
                            <span className={cn("h-2 w-2 rounded-full", m.is_online ? "bg-green-500" : "bg-gray-300")} />
                            {m.is_online ? "Online" : lastSeen(m.last_seen_at)}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span className="flex items-center gap-1 font-semibold">
                            <MessageSquare className="h-3.5 w-3.5 text-muted-foreground" /> {openChats(m.user.id)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {!isMe && (
                            <Button variant="ghost" size="sm" onClick={() => remove(m.id, m.user.full_name)} className="text-red-600 hover:bg-red-50">
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Role guide */}
        <div className="grid gap-3 sm:grid-cols-3">
          {ROLES.map((r) => (
            <div key={r.name} className="rounded-xl border border-border bg-card p-4">
              <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", r.color)}>{r.name}</span>
              <p className="mt-2 text-xs text-muted-foreground">{r.access}</p>
            </div>
          ))}
        </div>
      </div>

      <Dialog open={modalOpen} onClose={() => setModalOpen(false)}>
        <DialogHeader><DialogTitle>Add team member</DialogTitle></DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)}>
          <DialogContent>
            {modalError && <Alert variant="destructive">{modalError}</Alert>}
            <div className="space-y-1.5">
              <Label htmlFor="full_name">Full name</Label>
              <Input id="full_name" placeholder="Rahul Sharma" {...register("full_name")} />
              {errors.full_name && <p className="text-sm text-red-600">{errors.full_name.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" placeholder="rahul@company.com" {...register("email")} />
              {errors.email && <p className="text-sm text-red-600">{errors.email.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" placeholder="Min 8 characters" {...register("password")} />
              <p className="text-xs text-muted-foreground">Their login password. If the email already has a DeenX account, they keep their own password.</p>
              {errors.password && <p className="text-sm text-red-600">{errors.password.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="role_name">Role</Label>
              <Select id="role_name" {...register("role_name")}>
                {ROLES.map((r) => <option key={r.name} value={r.name}>{r.name} — {r.access}</option>)}
              </Select>
            </div>
          </DialogContent>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Adding..." : "Add member"}</Button>
          </DialogFooter>
        </form>
      </Dialog>
    </>
  );
}
