import { usePrototypeStore } from './stores/prototype-store';
import WelcomeScreen from './screens/WelcomeScreen';
import AnalysisScreen from './screens/AnalysisScreen';
import EditorScreen from './screens/EditorScreen';
import Toast from './components/Toast';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';

export default function App() {
  const currentAppScreen = usePrototypeStore((s) => s.currentAppScreen);
  useKeyboardShortcuts();

  return (
    <div className="h-screen w-screen flex flex-col bg-chrome-950 text-chrome-100">
      {currentAppScreen === 'welcome' && <WelcomeScreen />}
      {currentAppScreen === 'analysis' && <AnalysisScreen />}
      {currentAppScreen === 'editor' && <EditorScreen />}
      <Toast />
    </div>
  );
}
