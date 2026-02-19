import { create } from 'zustand';
import { temporal } from 'zundo';
import type {
  ScreenData,
  Hotspot,
  BBox,
  AIProviderType,
  PrototypeProject,
} from '../../shared/types';

// =============================================================================
// Interaction State Machine Types
// =============================================================================

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export type HotspotInteractionState =
  | { type: 'idle' }
  | { type: 'selecting'; hotspotId: string; startPos: { x: number; y: number } }
  | { type: 'dragging'; hotspotId: string; startBbox: BBox; offset: { x: number; y: number } }
  | { type: 'resizing'; hotspotId: string; handle: ResizeHandle; startBbox: BBox }
  | { type: 'drawing'; startPos: { x: number; y: number }; currentPos: { x: number; y: number } };

// =============================================================================
// App Screen (navigation state — which top-level screen is shown)
// =============================================================================

export type AppScreen = 'welcome' | 'analysis' | 'editor';

// =============================================================================
// Analysis Progress
// =============================================================================

export interface AnalysisProgress {
  phase: 'detecting' | 'mapping';
  current: number;
  total: number;
  message: string;
}

// =============================================================================
// Store State + Actions
// =============================================================================

interface PrototypeState {
  // --- Domain data (included in undo/redo) ---
  screens: Record<string, ScreenData>;
  screenOrder: string[];
  hotspots: Record<string, Hotspot>;
  startScreenId: string | null;
  provider: AIProviderType;

  // --- UI state (excluded from undo/redo) ---
  currentAppScreen: AppScreen;
  activeScreenId: string | null;
  selectedHotspotIds: string[];
  mode: 'edit' | 'preview';
  interactionState: HotspotInteractionState;

  // --- Analysis state ---
  analysisStatus: 'idle' | 'analyzing' | 'complete' | 'error' | 'cancelled';
  analysisProgress: AnalysisProgress | null;
  analysisErrors: string[];

  // --- Actions: Screens ---
  addScreens: (screens: ScreenData[]) => void;
  removeScreen: (screenId: string) => void;
  reorderScreens: (orderedIds: string[]) => void;
  renameScreen: (screenId: string, name: string) => void;

  // --- Actions: Hotspots ---
  addHotspot: (hotspot: Hotspot) => void;
  updateHotspot: (id: string, updates: Partial<Hotspot>) => void;
  removeHotspot: (id: string) => void;
  removeHotspots: (ids: string[]) => void;
  setHotspotTarget: (hotspotId: string, targetScreenId: string | null) => void;

  // --- Actions: Selection & UI ---
  setActiveScreen: (screenId: string) => void;
  selectHotspot: (id: string) => void;
  toggleHotspotSelection: (id: string) => void;
  clearSelection: () => void;
  setMode: (mode: 'edit' | 'preview') => void;
  setInteractionState: (state: HotspotInteractionState) => void;
  setCurrentAppScreen: (screen: AppScreen) => void;
  setProvider: (provider: AIProviderType) => void;

  // --- Actions: Project ---
  loadProject: (project: PrototypeProject) => void;
  toProject: () => PrototypeProject;

  // --- Actions: Analysis ---
  setAnalysisStatus: (status: PrototypeState['analysisStatus']) => void;
  setAnalysisProgress: (progress: AnalysisProgress | null) => void;
  addAnalysisError: (error: string) => void;
  clearAnalysisErrors: () => void;
  applyAIResults: (screenId: string, hotspots: Hotspot[]) => void;
  applyFullAIResults: (project: PrototypeProject) => void;

  // --- Actions: Reset ---
  reset: () => void;
}

// Fields excluded from undo/redo history
const UNDO_EXCLUDE_KEYS = new Set([
  'currentAppScreen',
  'activeScreenId',
  'selectedHotspotIds',
  'mode',
  'interactionState',
  'analysisStatus',
  'analysisProgress',
  'analysisErrors',
]);

const initialState = {
  screens: {} as Record<string, ScreenData>,
  screenOrder: [] as string[],
  hotspots: {} as Record<string, Hotspot>,
  startScreenId: null as string | null,
  provider: 'gemini' as AIProviderType,

  currentAppScreen: 'welcome' as AppScreen,
  activeScreenId: null as string | null,
  selectedHotspotIds: [] as string[],
  mode: 'edit' as const,
  interactionState: { type: 'idle' } as HotspotInteractionState,

  analysisStatus: 'idle' as const,
  analysisProgress: null as AnalysisProgress | null,
  analysisErrors: [] as string[],
};

export const usePrototypeStore = create<PrototypeState>()(
  temporal(
    (set, get) => ({
      ...initialState,

      // --- Screens ---

      addScreens: (screens) =>
        set((state) => {
          const newScreens = { ...state.screens };
          const newOrder = [...state.screenOrder];
          for (const s of screens) {
            newScreens[s.id] = s;
            if (!newOrder.includes(s.id)) {
              newOrder.push(s.id);
            }
          }
          return {
            screens: newScreens,
            screenOrder: newOrder,
            startScreenId: state.startScreenId ?? newOrder[0] ?? null,
            activeScreenId: state.activeScreenId ?? newOrder[0] ?? null,
          };
        }),

      removeScreen: (screenId) =>
        set((state) => {
          const { [screenId]: _, ...remainingScreens } = state.screens;
          const newOrder = state.screenOrder.filter((id) => id !== screenId);
          // Remove hotspots belonging to this screen and clear targets pointing to it
          const newHotspots: Record<string, Hotspot> = {};
          for (const [id, h] of Object.entries(state.hotspots)) {
            if (h.screenId === screenId) continue;
            newHotspots[id] = h.targetScreenId === screenId
              ? { ...h, targetScreenId: null }
              : h;
          }
          return {
            screens: remainingScreens,
            screenOrder: newOrder,
            hotspots: newHotspots,
            startScreenId:
              state.startScreenId === screenId
                ? newOrder[0] ?? null
                : state.startScreenId,
            activeScreenId:
              state.activeScreenId === screenId
                ? newOrder[0] ?? null
                : state.activeScreenId,
          };
        }),

      reorderScreens: (orderedIds) =>
        set(() => ({ screenOrder: orderedIds })),

      renameScreen: (screenId, name) =>
        set((state) => ({
          screens: {
            ...state.screens,
            [screenId]: { ...state.screens[screenId], name },
          },
        })),

      // --- Hotspots ---

      addHotspot: (hotspot) =>
        set((state) => ({
          hotspots: { ...state.hotspots, [hotspot.id]: hotspot },
        })),

      updateHotspot: (id, updates) =>
        set((state) => {
          const existing = state.hotspots[id];
          if (!existing) return state;
          return {
            hotspots: {
              ...state.hotspots,
              [id]: { ...existing, ...updates },
            },
          };
        }),

      removeHotspot: (id) =>
        set((state) => {
          const { [id]: _, ...remaining } = state.hotspots;
          return {
            hotspots: remaining,
            selectedHotspotIds: state.selectedHotspotIds.filter(
              (sid) => sid !== id
            ),
          };
        }),

      removeHotspots: (ids) =>
        set((state) => {
          const idSet = new Set(ids);
          const newHotspots: Record<string, Hotspot> = {};
          for (const [hId, h] of Object.entries(state.hotspots)) {
            if (!idSet.has(hId)) newHotspots[hId] = h;
          }
          return {
            hotspots: newHotspots,
            selectedHotspotIds: state.selectedHotspotIds.filter(
              (sid) => !idSet.has(sid)
            ),
          };
        }),

      setHotspotTarget: (hotspotId, targetScreenId) =>
        set((state) => {
          const h = state.hotspots[hotspotId];
          if (!h) return state;
          return {
            hotspots: {
              ...state.hotspots,
              [hotspotId]: { ...h, targetScreenId },
            },
          };
        }),

      // --- Selection & UI ---

      setActiveScreen: (screenId) =>
        set(() => ({
          activeScreenId: screenId,
          selectedHotspotIds: [],
          interactionState: { type: 'idle' },
        })),

      selectHotspot: (id) =>
        set(() => ({ selectedHotspotIds: [id] })),

      toggleHotspotSelection: (id) =>
        set((state) => {
          const selected = state.selectedHotspotIds;
          return {
            selectedHotspotIds: selected.includes(id)
              ? selected.filter((sid) => sid !== id)
              : [...selected, id],
          };
        }),

      clearSelection: () =>
        set(() => ({
          selectedHotspotIds: [],
          interactionState: { type: 'idle' },
        })),

      setMode: (mode) => set(() => ({ mode })),

      setInteractionState: (interactionState) =>
        set(() => ({ interactionState })),

      setCurrentAppScreen: (screen) =>
        set(() => ({ currentAppScreen: screen })),

      setProvider: (provider) => set(() => ({ provider })),

      // --- Project ---

      loadProject: (project) =>
        set(() => {
          const screens: Record<string, ScreenData> = {};
          for (const s of project.screens) {
            screens[s.id] = s;
          }
          const hotspots: Record<string, Hotspot> = {};
          for (const h of project.hotspots) {
            hotspots[h.id] = h;
          }
          const screenOrder = project.screens
            .sort((a, b) => a.order - b.order)
            .map((s) => s.id);

          return {
            screens,
            screenOrder,
            hotspots,
            startScreenId: project.startScreenId,
            provider: project.settings.provider,
            activeScreenId: screenOrder[0] ?? null,
            currentAppScreen: 'editor' as AppScreen,
          };
        }),

      toProject: () => {
        const state = get();
        const screens = state.screenOrder.map((id, i) => ({
          ...state.screens[id],
          order: i,
        }));
        const hotspots = Object.values(state.hotspots);
        return {
          version: 1 as const,
          screens,
          hotspots,
          startScreenId: state.startScreenId ?? state.screenOrder[0] ?? '',
          settings: { provider: state.provider },
        };
      },

      // --- Analysis ---

      setAnalysisStatus: (analysisStatus) => set(() => ({ analysisStatus })),

      setAnalysisProgress: (analysisProgress) =>
        set(() => ({ analysisProgress })),

      addAnalysisError: (error) =>
        set((state) => ({
          analysisErrors: [...state.analysisErrors, error],
        })),

      clearAnalysisErrors: () => set(() => ({ analysisErrors: [] })),

      applyAIResults: (screenId, hotspots) =>
        set((state) => {
          const newHotspots = { ...state.hotspots };
          for (const h of hotspots) {
            newHotspots[h.id] = { ...h, screenId };
          }
          return { hotspots: newHotspots };
        }),

      applyFullAIResults: (project) =>
        set(() => {
          const screens: Record<string, ScreenData> = {};
          for (const s of project.screens) {
            screens[s.id] = s;
          }
          const hotspots: Record<string, Hotspot> = {};
          for (const h of project.hotspots) {
            hotspots[h.id] = h;
          }
          const screenOrder = project.screens
            .sort((a, b) => a.order - b.order)
            .map((s) => s.id);

          return {
            screens,
            screenOrder,
            hotspots,
            startScreenId: project.startScreenId,
            provider: project.settings.provider,
          };
        }),

      // --- Reset ---

      reset: () => set(() => ({ ...initialState })),
    }),
    {
      // zundo options: only track domain data changes for undo/redo
      partialize: (state) => {
        const partial: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(state)) {
          if (typeof value !== 'function' && !UNDO_EXCLUDE_KEYS.has(key)) {
            partial[key] = value;
          }
        }
        return partial;
      },
      limit: 50,
    }
  )
);

// =============================================================================
// Selectors
// =============================================================================

export const selectOrderedScreens = (state: PrototypeState): ScreenData[] =>
  state.screenOrder
    .map((id) => state.screens[id])
    .filter(Boolean);

export const selectHotspotsForScreen = (screenId: string) =>
  (state: PrototypeState): Hotspot[] =>
    Object.values(state.hotspots).filter((h) => h.screenId === screenId);

export const selectActiveScreen = (state: PrototypeState): ScreenData | null =>
  state.activeScreenId ? state.screens[state.activeScreenId] ?? null : null;

export const selectSelectedHotspots = (state: PrototypeState): Hotspot[] =>
  state.selectedHotspotIds
    .map((id) => state.hotspots[id])
    .filter(Boolean);

export const selectUnlinkedHotspots = (state: PrototypeState): Hotspot[] =>
  Object.values(state.hotspots).filter((h) => h.targetScreenId === null);

export const selectScreenHotspotCount = (screenId: string) =>
  (state: PrototypeState): number =>
    Object.values(state.hotspots).filter((h) => h.screenId === screenId).length;
