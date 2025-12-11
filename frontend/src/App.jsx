import './App.css';
import MonitorsView from './components/monitorView';

function App() {
    return (
        <div className="app-shell">
            <header className="app-header">
                <div>
                    <h1>Monitor Layout</h1>
                    <p className="subtitle">Rearrange displays, adjust modes, and export your Hyprland config.</p>
                </div>
            </header>
            <main>
                <MonitorsView />
            </main>
        </div>
    );
}

export default App;
