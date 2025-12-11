import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GetMonitorsJSON, WriteMonitorConfig } from '../../wailsjs/go/main/App';
import './monitorView.css';

function MonitorsCanvas({ monitors, selected, onSelect, onMove }) {
    const [dragging, setDragging] = useState(null); // { name, offsetX, offsetY }
    const [canvasSize, setCanvasSize] = useState({ width: 1200, height: 700 });
    const canvasRef = useRef(null);
    const SNAP_DISTANCE = 800;
    const PADDING = 600;
    const hasMonitors = monitors.length > 0;

    useEffect(() => {
        const handleResize = () => {
            const width = Math.max(640, Math.min(window.innerWidth - 48, 1200));
            const height = Math.round(width * 0.6);
            setCanvasSize({ width, height });
        };

        handleResize();
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    const bounds = useMemo(() => {
        if (!hasMonitors) {
            return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
        }

        return monitors.reduce(
            (acc, m) => ({
                minX: Math.min(acc.minX, m.x),
                minY: Math.min(acc.minY, m.y),
                maxX: Math.max(acc.maxX, m.x + m.width),
                maxY: Math.max(acc.maxY, m.y + m.height),
            }),
            { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
        );
    }, [hasMonitors, monitors]);

    const paddedBounds = useMemo(
        () => ({
            minX: bounds.minX - PADDING,
            minY: bounds.minY - PADDING,
            maxX: bounds.maxX + PADDING,
            maxY: bounds.maxY + PADDING,
        }),
        [bounds],
    );

    const scale = useMemo(() => {
        const scaleX = canvasSize.width / (paddedBounds.maxX - paddedBounds.minX || 1);
        const scaleY = canvasSize.height / (paddedBounds.maxY - paddedBounds.minY || 1);
        return Math.min(scaleX, scaleY);
    }, [canvasSize.height, canvasSize.width, paddedBounds.maxX, paddedBounds.minX, paddedBounds.maxY, paddedBounds.minY]);

    const snapPosition = useCallback(
        (name, rawX, rawY) => {
            let snappedX = rawX;
            let snappedY = rawY;

            const draggedMonitor = monitors.find((m) => m.name === name);
            if (!draggedMonitor) return { snappedX, snappedY };

            monitors.forEach((other) => {
                if (other.name === name) return;

                const otherRight = other.x + other.width;
                const otherBottom = other.y + other.height;

                if (Math.abs(rawX - otherRight) < SNAP_DISTANCE) {
                    snappedX = otherRight;
                }

                if (Math.abs(rawX + draggedMonitor.width - other.x) < SNAP_DISTANCE) {
                    snappedX = other.x - draggedMonitor.width;
                }

                if (Math.abs(rawY - otherBottom) < SNAP_DISTANCE) {
                    snappedY = otherBottom;
                }

                if (Math.abs(rawY + draggedMonitor.height - other.y) < SNAP_DISTANCE) {
                    snappedY = other.y - draggedMonitor.height;
                }

                if (Math.abs(rawY - other.y) < SNAP_DISTANCE) {
                    snappedY = other.y;
                }

                if (Math.abs(rawX - other.x) < SNAP_DISTANCE) {
                    snappedX = other.x;
                }
            });

            return { snappedX, snappedY };
        },
        [monitors],
    );

    const handleMouseMove = useCallback(
        (e) => {
            if (!dragging || !canvasRef.current) return;

            const canvasRect = canvasRef.current.getBoundingClientRect();
            const offsetX = e.clientX - canvasRect.left - dragging.offsetX;
            const offsetY = e.clientY - canvasRect.top - dragging.offsetY;

            const rawX = Math.round(offsetX / scale + paddedBounds.minX);
            const rawY = Math.round(offsetY / scale + paddedBounds.minY);

            const { snappedX, snappedY } = snapPosition(dragging.name, rawX, rawY);
            onMove(dragging.name, snappedX, snappedY);
        },
        [dragging, onMove, paddedBounds.minX, paddedBounds.minY, scale, snapPosition],
    );

    const handleMouseUp = useCallback(() => {
        setDragging(null);
    }, []);

    useEffect(() => {
        if (!dragging) return undefined;

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);
        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        };
    }, [dragging, handleMouseMove, handleMouseUp]);

    return (
        <div
            ref={canvasRef}
            className="canvas-shell"
            style={{ width: `${canvasSize.width}px`, height: `${canvasSize.height}px` }}
            aria-label="Monitor layout canvas"
        >
            {monitors.map((m) => {
                const left = (m.x - paddedBounds.minX) * scale;
                const top = (m.y - paddedBounds.minY) * scale;

                const width = m.width * scale;
                const height = m.height * scale;

                const isDragging = dragging?.name === m.name;

                return (
                    <div
                        key={m.name}
                        onMouseDown={(e) => {
                            const boxRect = e.currentTarget.getBoundingClientRect();
                            const offsetX = e.clientX - boxRect.left;
                            const offsetY = e.clientY - boxRect.top;
                            setDragging({ name: m.name, offsetX, offsetY });
                            onSelect(m);
                        }}
                        className={`monitor-tile${selected?.name === m.name ? ' selected' : ''}${
                            isDragging ? ' dragging' : ''
                        }`}
                        style={{ left, top, width, height }}
                        role="button"
                        tabIndex={0}
                        aria-label={`Monitor ${m.name}`}
                    >
                        <div>
                            <strong>{m.name}</strong>
                            <div className="helper-text">
                                {m.make}-{m.model}
                            </div>
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

function MonitorsView() {
    const [monitors, setMonitors] = useState([]);
    const [selectedMonitor, setSelectedMonitor] = useState(null);
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(true);
    const [status, setStatus] = useState('');

    useEffect(() => {
        const fetchMonitors = async () => {
            try {
                const json = await GetMonitorsJSON();
                const parsed = JSON.parse(json);
                setMonitors(parsed);
                setSelectedMonitor(parsed[0] || null);
            } catch (err) {
                console.error('Error parsing monitor data:', err);
                setError('Failed to load monitors. Please retry or check your configuration.');
            } finally {
                setLoading(false);
            }
        };
        fetchMonitors();
    }, []);

    const syncSelectedMonitor = useCallback(
        (updates) => {
            setMonitors((prev) =>
                prev.map((m) => (m.name === selectedMonitor?.name ? { ...m, ...updates } : m)),
            );
            setSelectedMonitor((prev) => (prev ? { ...prev, ...updates } : prev));
        },
        [selectedMonitor?.name],
    );

    const handleMonitorClick = (monitor) => {
        setSelectedMonitor(monitor);
        setStatus('');
    };

    const handleMoveMonitor = (name, newX, newY) => {
        setMonitors((prev) => prev.map((m) => (m.name === name ? { ...m, x: newX, y: newY } : m)));

        if (selectedMonitor?.name === name) {
            setSelectedMonitor((prev) => (prev ? { ...prev, x: newX, y: newY } : prev));
        }
    };

    const toggleWorkspace = (workspaceNum) => {
        if (!selectedMonitor) return;

        const current = selectedMonitor.workspaces || [];
        const updated = current.includes(workspaceNum)
            ? current.filter((w) => w !== workspaceNum)
            : [...current, workspaceNum].sort();

        syncSelectedMonitor({ workspaces: updated });
    };

    const generateMonitorLine = (m) => {
        return `monitor=${m.name},${m.width}x${m.height}@${m.refreshRate},${m.x}x${m.y},${m.scale},transform,${m.transform}`;
    };

    const monitorConfig = useMemo(() => {
        const monitorLines = monitors.map(generateMonitorLine);
        const workspaceLines = monitors.flatMap((m) =>
            (m.workspaces || []).map((ws) => `workspace=${ws},monitor:${m.name}`),
        );

        return [...monitorLines, ...workspaceLines].join('\n');
    }, [monitors]);

    if (loading) {
        return <p className="helper-text">Loading monitors…</p>;
    }

    if (error) {
        return <p className="status-banner">{error}</p>;
    }

    return (
        <div className="monitor-layout">
            <MonitorsCanvas
                monitors={monitors}
                selected={selectedMonitor}
                onSelect={handleMonitorClick}
                onMove={handleMoveMonitor}
            />

            {selectedMonitor && (
                <div className="controls-panel" aria-live="polite">
                    <div className="action-row">
                        <div>
                            <h2>{selectedMonitor.name}</h2>
                            <p className="helper-text">Adjust resolution, rotation, and workspace assignments.</p>
                        </div>
                        <div className="meta-row">
                            <span>
                                Position: {selectedMonitor.x}x{selectedMonitor.y}
                            </span>
                            <span>
                                Scale: {selectedMonitor.scale}
                            </span>
                        </div>
                    </div>

                    <div className="form-row">
                        <label htmlFor="mode-select">Mode</label>
                        <select
                            id="mode-select"
                            className="select-input"
                            value={`${selectedMonitor.width}x${selectedMonitor.height}@${selectedMonitor.refreshRate.toFixed(2)}Hz`}
                            onChange={(e) => {
                                const [res, rateStr] = e.target.value.split('@');
                                const [width, height] = res.split('x').map(Number);
                                const refreshRate = parseFloat(rateStr.replace('Hz', ''));
                                syncSelectedMonitor({ width, height, refreshRate });
                            }}
                        >
                            {selectedMonitor.availableModes.map((mode) => (
                                <option key={mode} value={mode}>
                                    {mode.replace('@', ' @ ')}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="form-row">
                        <label htmlFor="rotation-select">Rotation</label>
                        <select
                            id="rotation-select"
                            className="select-input"
                            value={selectedMonitor.transform}
                            onChange={(e) => syncSelectedMonitor({ transform: parseInt(e.target.value, 10) })}
                        >
                            <option value="0">Normal (0°)</option>
                            <option value="1">90°</option>
                            <option value="2">180° (Upside Down)</option>
                            <option value="3">270°</option>
                        </select>
                    </div>

                    <div className="form-row">
                        <label htmlFor="workspaces">Assigned Workspaces</label>
                        <div id="workspaces" className="checklist">
                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                                <label key={n} style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                                    <input
                                        type="checkbox"
                                        checked={selectedMonitor.workspaces?.includes(n) || false}
                                        onChange={() => toggleWorkspace(n)}
                                    />
                                    {n}
                                </label>
                            ))}
                        </div>
                        <p className="helper-text">Use workspaces to pin applications to a specific display.</p>
                    </div>

                    <div className="form-row">
                        <label htmlFor="config-preview">Config Preview</label>
                        <code id="config-preview" className="code-block">
                            {monitorConfig}
                        </code>
                    </div>

                    <button
                        className="save-button"
                        onClick={async () => {
                            setStatus('');
                            const result = await WriteMonitorConfig(monitorConfig);
                            setStatus(result);
                        }}
                    >
                        Save to monitors.conf
                    </button>
                    {status && <div className="status-banner">{status}</div>}
                </div>
            )}
        </div>
    );
}

export default MonitorsView;
