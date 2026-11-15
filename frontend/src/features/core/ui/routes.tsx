import { Alert, AlertDescription } from "./coss/alert.js";
import { CircleXIcon, LogOutIcon } from "lucide-react";
import { APP_NAME } from "@app/common/features/core/utils/app-name";
import { useMemo } from "react";
import { StickyNoteIcon } from "lucide-react";
import {
  Link,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useMatch,
} from "react-router";
import { NoteEditPage } from "../../notes/ui/note-edit-page.js";
import { ComponentLibraryPage } from "../../component-library/ui/component-library-page.js";
import { NotesPage } from "../../notes/ui/notes-page.js";
import { AuthProvider, useAuth } from "../../auth/ui/auth-context.js";
import { SessionGate } from "../../auth/ui/session-gate.js";
import { LoginPage } from "../../auth/ui/login-page.js";
import { SignUpPage } from "../../auth/ui/sign-up-page.js";
import { Spinner } from "./coss/spinner.js";
import { Button } from "./coss/button.js";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  useSidebar,
} from "./coss/sidebar.js";
import { ErrorBoundary } from "./error-boundary.js";
import { PageErrorFallback } from "./error-fallbacks.js";
import type { ProtectedPageContext } from "./signed-in-user.js";

function ProtectedLayout() {
  const { logic, state } = useAuth();
  const location = useLocation();
  const { setOpenMobile } = useSidebar();
  const signingOut = state.signOutState === "running";
  // The session gate renders this layout only for a signed-in user.
  const pageContext = useMemo<ProtectedPageContext>(
    () => ({ user: { id: state.userId ?? "" }, authEvents: logic.events }),
    [state.userId, logic.events],
  );
  return (
    <>
      <Sidebar>
        <header className="flex min-h-0 flex-1 flex-col">
          <SidebarHeader>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  render={<Link to="/" />}
                  onClick={() => setOpenMobile(false)}
                >
                  {APP_NAME}
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <nav aria-label="Main navigation">
                <NotesNavigation />
              </nav>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter>
            <p className="truncate text-sm text-muted-foreground">
              {state.userName}
            </p>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  disabled={signingOut}
                  aria-busy={signingOut || undefined}
                  onClick={() => {
                    setOpenMobile(false);
                    void logic.signOut();
                  }}
                >
                  {signingOut ? (
                    <Spinner aria-hidden="true" />
                  ) : (
                    <LogOutIcon aria-hidden="true" />
                  )}
                  Sign out
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </header>
      </Sidebar>
      <SidebarInset className="min-w-0">
        <div className="flex items-center gap-2 p-3 md:px-8 md:pt-6">
          <SidebarTrigger />
          <span className="text-sm text-muted-foreground">{APP_NAME}</span>
        </div>
        <div className="ui-app-content flex flex-col gap-4">
          {state.signOutError && (
            <div className="mx-auto flex w-full min-w-0 max-w-(--width-page) flex-col gap-4 px-4 pt-6 pb-0 in-data-[slot=sidebar-inset]:max-w-(--width-content) in-data-[slot=sidebar-inset]:px-3 in-data-[slot=sidebar-inset]:pt-0 md:in-data-[slot=sidebar-inset]:px-8">
              <Alert variant="error">
                <CircleXIcon aria-hidden="true" />
                <AlertDescription>{state.signOutError}</AlertDescription>
              </Alert>
            </div>
          )}
          <ErrorBoundary resetKey={location.key} Fallback={PageErrorFallback}>
            <Outlet context={pageContext} />
          </ErrorBoundary>
        </div>
      </SidebarInset>
    </>
  );
}

function NotesNavigation() {
  const notesMatch = useMatch({ path: "/notes", end: false });
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          isActive={Boolean(notesMatch)}
          onClick={() => setOpenMobile(false)}
          render={
            <Link to="/notes" aria-current={notesMatch ? "page" : undefined} />
          }
        >
          <StickyNoteIcon aria-hidden="true" /> Notes
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

/** Router-agnostic composition: BrowserRouter in live, MemoryRouter in tests. */
export function AppRoutes() {
  return (
    <AuthProvider>
      <div>
        <Routes>
          <Route
            path="/login"
            element={
              <div
                data-slot="page"
                className="mx-auto flex w-full min-w-0 max-w-(--width-page) flex-col gap-4 px-4 pt-6 pb-8 in-data-[slot=sidebar-inset]:max-w-(--width-content) in-data-[slot=sidebar-inset]:px-3 in-data-[slot=sidebar-inset]:pt-0 md:in-data-[slot=sidebar-inset]:px-8"
              >
                <LoginPage />
              </div>
            }
          />
          <Route
            path="/sign-up"
            element={
              <div
                data-slot="page"
                className="mx-auto flex w-full min-w-0 max-w-(--width-page) flex-col gap-4 px-4 pt-6 pb-8 in-data-[slot=sidebar-inset]:max-w-(--width-content) in-data-[slot=sidebar-inset]:px-3 in-data-[slot=sidebar-inset]:pt-0 md:in-data-[slot=sidebar-inset]:px-8"
              >
                <SignUpPage />
              </div>
            }
          />
          <Route path="/components" element={<ComponentLibraryPage />} />
          <Route element={<SessionGate />}>
            <Route
              element={
                <SidebarProvider>
                  <ProtectedLayout />
                </SidebarProvider>
              }
            >
              {/* The app has no start page of its own yet. */}
              <Route path="/" element={<Navigate to="/notes" replace />} />
              <Route path="/notes" element={<NotesPage />} />
              <Route path="/notes/:noteId" element={<NoteEditPage />} />
              <Route
                path="*"
                element={
                  <div
                    data-slot="page"
                    className="mx-auto flex w-full min-w-0 max-w-(--width-page) flex-col gap-4 px-4 pt-6 pb-8 in-data-[slot=sidebar-inset]:max-w-(--width-content) in-data-[slot=sidebar-inset]:px-3 in-data-[slot=sidebar-inset]:pt-0 md:in-data-[slot=sidebar-inset]:px-8"
                  >
                    <header className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0">
                        <h1 className="text-2xl leading-(--leading-page-title) font-semibold text-balance">
                          Page not found
                        </h1>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {
                          <Button
                            variant="outline"
                            render={({ role: _role, ...props }) => (
                              <Link {...props} to="/notes" />
                            )}
                          >
                            Go to your notes
                          </Button>
                        }
                      </div>
                    </header>
                  </div>
                }
              />
            </Route>
          </Route>
        </Routes>
      </div>
    </AuthProvider>
  );
}
