"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import deleteDialogStyles from "./TakeHomePaySavedScenarioDeleteDialog.module.css";
import { TakeHomePayScenarioComparison } from "@/components/finance/TakeHomePayScenarioComparison";
import { SAVED_SCENARIO_NAME_MAX_LENGTH, validateSavedScenarioForActiveLoad, type SavedScenario, type TakeHomePaySavingsScenarioInput } from "@/lib/finance/savedScenarios";
import { canCompareSavedScenarios, MAX_SAVED_SCENARIOS_TO_COMPARE, selectedSavedScenarios, toggleSavedScenarioComparisonSelection } from "@/lib/finance/takeHomePay/savedScenarioComparison";

type Props = { input: TakeHomePaySavingsScenarioInput | null; onLoad: (input: TakeHomePaySavingsScenarioInput) => void };
type ApiList = { scenarios: SavedScenario[]; limit: number };
const formatDate = (value: string) => { const date = new Date(value); return Number.isNaN(date.getTime()) ? "Saved recently" : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(date); };
async function readError(response: Response): Promise<string> { const body = await response.json().catch(() => null) as { error?: unknown } | null; return typeof body?.error === "string" ? body.error : "Unable to update saved scenarios."; }

export function TakeHomePaySavedScenarios({ input, onLoad }: Props) {
  const [scenarios, setScenarios] = useState<SavedScenario[]>([]);
  const [limit, setLimit] = useState(5);
  const [isLoading, setIsLoading] = useState(true);
  const [name, setName] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [scenarioPendingDeletion, setScenarioPendingDeletion] = useState<SavedScenario | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const deleteDialogRef = useRef<HTMLDivElement>(null);
  const cancelDeleteButtonRef = useRef<HTMLButtonElement>(null);
  const deleteTriggerRef = useRef<HTMLButtonElement>(null);
  const isSaveDisabled = isSaving || !input || scenarios.length >= limit;
  const remainingNameCharacters = SAVED_SCENARIO_NAME_MAX_LENGTH - name.length;
  const selected = useMemo(() => selectedSavedScenarios(scenarios, selectedIds), [scenarios, selectedIds]);
  const canCompare = canCompareSavedScenarios(selectedIds) && selected.length === selectedIds.length;
  const selectionAtLimit = selectedIds.length >= MAX_SAVED_SCENARIOS_TO_COMPARE;

  async function load() {
    setIsLoading(true);
    try {
      const response = await fetch("/api/finance/take-home-pay-savings/scenarios", { cache: "no-store" });
      if (!response.ok) throw new Error(await readError(response));
      const data = await response.json() as ApiList;
      setScenarios(data.scenarios); setLimit(data.limit);
      setSelectedIds((current) => current.filter((id) => data.scenarios.some((scenario) => scenario.id === id)));
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to load saved scenarios."); }
    finally { setIsLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  useEffect(() => { if (!comparisonOpen) return; if (!canCompare) setComparisonOpen(false); }, [canCompare, comparisonOpen]);
  useEffect(() => {
    if (!scenarioPendingDeletion) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [scenarioPendingDeletion]);
  useEffect(() => {
    if (!scenarioPendingDeletion) return;
    const trigger = deleteTriggerRef.current;
    cancelDeleteButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); if (!isDeleting) { setScenarioPendingDeletion(null); queueMicrotask(() => trigger?.focus()); } return; }
      if (event.key !== "Tab") return;
      const focusable = deleteDialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
      if (!focusable?.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isDeleting, scenarioPendingDeletion]);

  async function save() {
    if (!input) return;
    setIsSaving(true); setMessage(null);
    try {
      const response = await fetch("/api/finance/take-home-pay-savings/scenarios", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, input }) });
      if (!response.ok) throw new Error(await readError(response));
      const data = await response.json() as { scenario: SavedScenario; limit: number };
      setScenarios((current) => [data.scenario, ...current]); setLimit(data.limit); setName(""); setMessage(`Saved ${data.scenario.name}.`); nameInputRef.current?.focus();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to save scenario."); }
    finally { setIsSaving(false); }
  }
  async function rename(scenario: SavedScenario) {
    try {
      const response = await fetch(`/api/finance/take-home-pay-savings/scenarios/${encodeURIComponent(scenario.id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: renameValue }) });
      if (!response.ok) throw new Error(await readError(response));
      const data = await response.json() as { scenario: SavedScenario };
      setScenarios((current) => current.map((item) => item.id === scenario.id ? data.scenario : item)); setRenamingId(null); setMessage(`Renamed to ${data.scenario.name}.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to rename scenario."); }
  }
  async function confirmDelete() {
    if (!scenarioPendingDeletion) return;
    setIsDeleting(true); setDeleteError(null);
    try {
      const response = await fetch(`/api/finance/take-home-pay-savings/scenarios/${encodeURIComponent(scenarioPendingDeletion.id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await readError(response));
      const removed = scenarioPendingDeletion;
      setScenarios((current) => current.filter((scenario) => scenario.id !== removed.id));
      setSelectedIds((current) => current.filter((id) => id !== removed.id));
      setScenarioPendingDeletion(null); setMessage(`Deleted ${removed.name}.`); queueMicrotask(() => deleteTriggerRef.current?.focus());
    } catch (error) { setDeleteError(error instanceof Error ? error.message : "Unable to delete scenario."); }
    finally { setIsDeleting(false); }
  }
  function toggleSelection(id: string) {
    if (!selectedIds.includes(id) && selectionAtLimit) { setMessage("You can compare up to four saved scenarios. Remove one to select another."); return; }
    setSelectedIds((current) => toggleSavedScenarioComparisonSelection(current, id)); setMessage(null);
  }
  function cancelDelete() { if (isDeleting) return; setScenarioPendingDeletion(null); queueMicrotask(() => deleteTriggerRef.current?.focus()); }
  const deleteDialog = scenarioPendingDeletion && typeof document !== "undefined" ? createPortal(<div className={`${deleteDialogStyles.overlay} finance-scenario-delete-overlay`} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) cancelDelete(); }}><div ref={deleteDialogRef} className={`${deleteDialogStyles.dialog} finance-scenario-delete-dialog`} role="dialog" aria-modal="true" aria-labelledby="delete-saved-scenario-title" aria-describedby="delete-saved-scenario-description"><h2 id="delete-saved-scenario-title" className={deleteDialogStyles.title}>Delete saved scenario?</h2><p className={`${deleteDialogStyles.name} finance-scenario-delete-name`}>{scenarioPendingDeletion.name}</p><p id="delete-saved-scenario-description" className={deleteDialogStyles.body}>This action cannot be undone.</p>{deleteError ? <p className={`${deleteDialogStyles.error} finance-scenario-delete-error`} role="alert">{deleteError}</p> : null}{isDeleting ? <p className={`${deleteDialogStyles.progress} finance-scenario-delete-progress`} role="status">Deleting scenario…</p> : null}<div className={`${deleteDialogStyles.actions} finance-scenario-delete-actions`}><button ref={cancelDeleteButtonRef} type="button" className="btn-secondary" onClick={cancelDelete} disabled={isDeleting}>Cancel</button><button type="button" className="btn-danger-solid" onClick={() => void confirmDelete()} disabled={isDeleting}>{isDeleting ? "Deleting…" : "Delete scenario"}</button></div></div></div>, document.body) : null;

  return <section id="saved-scenarios" className="finance-fidelity-scenarios" aria-label="Your saved scenarios"><header className="finance-scenarios-header"><div className="finance-scenarios-header-copy"><h2>Your Saved Scenarios</h2><small>{scenarios.length} of {limit} saved</small></div><button type="submit" form="saved-scenario-form" className="finance-calc-reset btn-secondary finance-scenarios-save-action" disabled={isSaveDisabled}>{isSaving ? "Saving…" : "Save"}</button></header><form id="saved-scenario-form" className="finance-scenarios-save" onSubmit={(event) => { event.preventDefault(); void save(); }}><label htmlFor="saved-scenario-name">Scenario name</label><div className="finance-scenarios-save-controls"><input ref={nameInputRef} id="saved-scenario-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={SAVED_SCENARIO_NAME_MAX_LENGTH} placeholder="e.g., Austin baseline" aria-describedby="saved-scenario-name-count" /><small id="saved-scenario-name-count">{remainingNameCharacters} characters remaining</small></div></form>{message ? <p className="finance-scenarios-message" role="status">{message}</p> : null}<div className="finance-scenarios-list" aria-live="polite">{isLoading ? <p className="finance-scenarios-empty">Loading saved scenarios…</p> : scenarios.length === 0 ? <div className="finance-scenarios-empty"><b>Save your first scenario</b><span>Capture this estimate so you can revisit it later.</span></div> : <><div className="finance-scenario-list-header" aria-hidden="true"><span/><span>Scenario Name</span><span>Creation Date</span></div>{scenarios.map((scenario) => <article key={scenario.id} className="finance-scenario-row">{renamingId === scenario.id ? <form className="finance-scenario-rename" onSubmit={(event) => { event.preventDefault(); void rename(scenario); }}><label htmlFor={`rename-scenario-${scenario.id}`}>Rename scenario</label><input id={`rename-scenario-${scenario.id}`} value={renameValue} onChange={(event) => setRenameValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); setRenamingId(null); } }} maxLength={SAVED_SCENARIO_NAME_MAX_LENGTH} autoFocus /><small>{SAVED_SCENARIO_NAME_MAX_LENGTH - renameValue.length} characters remaining</small><div><button type="submit">Save</button><button type="button" onClick={() => setRenamingId(null)}>Cancel</button></div></form> : <><label className="finance-scenario-compare"><input type="checkbox" checked={selectedIds.includes(scenario.id)} onChange={() => toggleSelection(scenario.id)} disabled={!selectedIds.includes(scenario.id) && selectionAtLimit} /><span className="sr-only">Select {scenario.name} for comparison</span></label><div className="finance-scenario-details"><b title={scenario.name}>{scenario.name}</b></div><small className="finance-scenario-date">{formatDate(scenario.createdAt)}</small><div className="finance-scenario-actions"><button type="button" className="finance-scenario-action-load" onClick={() => { const validated = validateSavedScenarioForActiveLoad(scenario); if (!validated.ok) { setMessage(validated.error); return; } onLoad(validated.input); setMessage(`Loaded ${scenario.name}.`); }}>Load</button><button type="button" className="finance-scenario-action-rename" onClick={() => { setRenamingId(scenario.id); setRenameValue(scenario.name); }}>Rename</button><button type="button" className="finance-scenario-action-delete" onClick={(event) => { deleteTriggerRef.current = event.currentTarget; setDeleteError(null); setMessage(null); setScenarioPendingDeletion(scenario); }}>Delete</button></div></>}</article>)}</>}</div>{selected.length > 0 ? <section className="finance-scenario-comparison-tray" role="region" aria-label="Selected scenarios for comparison"><header><b>Selected for Comparison</b><span>{selected.length} of {MAX_SAVED_SCENARIOS_TO_COMPARE} selected</span></header><div className="finance-scenario-comparison-table-header" aria-hidden="true"><span>Scenario Name</span><span>Actions</span></div><ul className="finance-scenario-comparison-selection-list">{selected.map((scenario) => <li key={scenario.id}><span title={scenario.name}>{scenario.name}</span><button type="button" className="finance-calc-reset btn-secondary finance-scenarios-save-action finance-scenario-comparison-action finance-scenario-comparison-remove" onClick={() => toggleSelection(scenario.id)} aria-label={`Remove ${scenario.name} from comparison`}>Remove</button></li>)}</ul><footer><div><button type="button" className="finance-calc-reset btn-secondary finance-scenarios-save-action finance-scenario-comparison-action finance-scenario-comparison-remove-all" onClick={() => setSelectedIds([])}>Remove All</button><button type="button" className="finance-calc-reset btn-secondary finance-scenarios-save-action finance-scenario-comparison-action finance-scenario-compare-submit" disabled={!canCompare} onClick={() => setComparisonOpen(true)}>Compare</button></div></footer></section> : null}{deleteDialog}<TakeHomePayScenarioComparison scenarios={selected} open={comparisonOpen} onClose={() => setComparisonOpen(false)} /></section>;
}