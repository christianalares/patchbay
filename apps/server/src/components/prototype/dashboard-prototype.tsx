import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PrototypePolicyForm } from "../forms/prototype-policy-form";
import { Icon } from "../icon";
import { ThemeSwitcher } from "../theme-switcher";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { TooltipProvider } from "../ui/tooltip";
import {
  AccessGroupPrototype,
  ClientsTable,
  ConnectionsTable,
} from "./access-group-prototype";
import { ActivityPrototype } from "./activity-prototype";
import {
  type DashboardSearch,
  getGroup,
  initialPolicies,
} from "./dashboard-data";
import {
  CopyButton,
  DraftLink,
  PageHeading,
  SectionHeading,
  StatusBadge,
} from "./dashboard-elements";
import { DashboardSidebar } from "./dashboard-sidebar";
import "./dashboard-prototype.css";

export function DashboardPrototype({ search }: { search: DashboardSearch }) {
  const navigate = useNavigate({ from: "/prototype/dashboard/" });
  const [policies, setPolicies] = useState(initialPolicies);
  const [revoked, setRevoked] = useState(new Set<string>());
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (search.view || search.group) {
      setMobileOpen(false);
      setNotice("");
    }
  }, [search.view, search.group]);

  useEffect(() => {
    if (!mobileOpen) {
      return;
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [mobileOpen]);

  const onRevoke = (id: string) => {
    setRevoked((current) => new Set([...current, id]));
    setNotice(
      "Client revoked in this draft. Reload the page to reset the sample data.",
    );
  };
  const group = getGroup(search.group);
  const samplePassword = "draft-only-moss-river-copper";

  return (
    <TooltipProvider>
      <div className="dashboard-prototype">
        <a href="#draft-main" className="prototype-skip-link">
          Skip to content
        </a>
        <div className="prototype-mobile-header">
          <Button
            variant="ghost"
            size="icon"
            aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={mobileOpen}
            aria-controls="draft-navigation"
            onClick={() => setMobileOpen(!mobileOpen)}
          >
            <Icon name={mobileOpen ? "sidebarClose" : "sidebarOpen"} />
          </Button>
          <span className="font-semibold">Patchbay</span>
          <span className="ml-auto text-xs text-muted-foreground">
            Design draft
          </span>
          <ThemeSwitcher />
        </div>
        <DashboardSidebar search={search} mobileOpen={mobileOpen} />
        <main id="draft-main" className="prototype-main" tabIndex={-1}>
          {search.view === "activity" && <ActivityPrototype />}
          {search.view === "groups" && (
            <AccessGroupPrototype
              search={search}
              policies={policies}
              revoked={revoked}
              onRevoke={onRevoke}
              onGroupChange={(value) => {
                void navigate({ search: { ...search, group: value } });
              }}
            />
          )}
          {search.view === "connections" && (
            <>
              <PageHeading
                title="Connections"
                description="Your shared connections. Choose what each Access Group can reach."
                actions={
                  <Button
                    nativeButton={false}
                    className="prototype-button prototype-primary-button"
                    render={
                      <DraftLink search={{ ...search, view: "policy" }} />
                    }
                  >
                    <Icon name="plus" />
                    Connect app
                  </Button>
                }
              />
              <div className="mb-6 flex items-center gap-2 text-xs text-muted-foreground">
                <StatusBadge>3 connected</StatusBadge>
                <span>17 tools available across your installation</span>
              </div>
              <ConnectionsTable
                search={search}
                policies={policies}
                allConnections
              />
            </>
          )}
          {search.view === "clients" && (
            <>
              <PageHeading
                title="Clients"
                description="Devices and agents authorized to use your Access Groups."
              />
              <ClientsTable
                search={search}
                revoked={revoked}
                onRevoke={onRevoke}
                allGroups
              />
            </>
          )}
          {search.view === "settings" && (
            <>
              <PageHeading
                title="Settings"
                description="Your installation, your preferences."
                section="System"
              />
              <Card className="prototype-settings-card">
                <CardContent>
                  <SectionHeading
                    title="Appearance"
                    description="Choose a theme, or follow your system. Your preference is saved in this browser."
                  />
                  <ThemeSwitcher />
                </CardContent>
              </Card>
              <Card className="prototype-settings-card">
                <CardContent>
                  <SectionHeading title="Installation" />
                  <dl className="grid grid-cols-[auto_1fr] gap-x-8 gap-y-4 text-xs">
                    <dt className="text-muted-foreground">Address</dt>
                    <dd className="font-mono">127.0.0.1:3000</dd>
                    <dt className="text-muted-foreground">Owner</dt>
                    <dd>demo@example.test</dd>
                    <dt className="text-muted-foreground">Timezone</dt>
                    <dd>Europe/Stockholm</dd>
                    <dt className="text-muted-foreground">
                      Activity retention
                    </dt>
                    <dd>30 days</dd>
                  </dl>
                </CardContent>
              </Card>
            </>
          )}
          {search.view === "enrollment" && (
            <>
              <PageHeading
                title="Enrollment password"
                description={`Connect a client to ${group.name}.`}
                section="Access groups"
              />
              <Card className="prototype-settings-card">
                <CardContent className="space-y-5">
                  <SectionHeading
                    title="Enroll an MCP client"
                    description="Add this MCP endpoint to your client. Enter the Enrollment Password during its browser OAuth enrollment."
                  />
                  <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                    <code className="break-all text-xs">
                      http://127.0.0.1:3000/mcp/{group.endpoint}
                    </code>
                    <CopyButton
                      value={`http://127.0.0.1:3000/mcp/${group.endpoint}`}
                    />
                  </div>
                  <div>
                    <p className="mb-2 text-xs text-muted-foreground">
                      Fictional Enrollment Password
                    </p>
                    <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                      <code className="break-all text-xs">
                        {samplePassword}
                      </code>
                      <CopyButton
                        value={samplePassword}
                        label="Copy fictional password"
                      />
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    This password is sample data. In the live application,
                    revealing a password requires Owner verification.
                  </p>
                  <Button
                    nativeButton={false}
                    variant="outline"
                    className="prototype-button"
                    render={
                      <DraftLink search={{ ...search, view: "groups" }} />
                    }
                  >
                    Back to {group.name}
                  </Button>
                </CardContent>
              </Card>
            </>
          )}
          {search.view === "policy" && (
            <>
              <PageHeading
                title={`${search.app} policy`}
                description={`Choose what clients in ${group.name} can reach.`}
                section="Access groups"
              />
              <Card className="prototype-settings-card">
                <CardContent>
                  <PrototypePolicyForm
                    key={`${search.group}-${search.app}`}
                    id="prototype-policy"
                    search={search}
                    policy={policies[search.group][search.app]}
                    onSubmit={(policy) => {
                      setPolicies((current) => {
                        return {
                          ...current,
                          [search.group]: {
                            ...current[search.group],
                            [search.app]: policy,
                          },
                        };
                      });
                      void navigate({ search: { ...search, view: "groups" } });
                    }}
                  />
                  <div className="mt-6 flex gap-2">
                    <Button
                      type="submit"
                      form="prototype-policy"
                      className="prototype-button prototype-primary-button"
                    >
                      Save draft policy
                    </Button>
                    <Button
                      nativeButton={false}
                      variant="outline"
                      className="prototype-button"
                      render={
                        <DraftLink search={{ ...search, view: "groups" }} />
                      }
                    >
                      Cancel
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </>
          )}
          {notice && (
            <p
              role="status"
              className="mt-4 rounded-lg border bg-card px-4 py-3 text-xs text-muted-foreground"
            >
              {notice}
            </p>
          )}
          <footer className="prototype-draft-note">
            <Icon name="experiment" className="size-3" />
            <span>Design draft · Fictional data · Changes reset on reload</span>
          </footer>
        </main>
      </div>
    </TooltipProvider>
  );
}
