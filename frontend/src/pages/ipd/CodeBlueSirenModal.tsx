import React, { useState, useEffect, useRef } from 'react';
import {
  AlertOctagon,
  Volume2,
  VolumeX,
  X,
  HeartCrack,
  Activity,
  Zap,
  Clock,
  ShieldCheck,
  CheckCircle,
  AlertTriangle,
} from 'lucide-react';
import { ipdService, CodeBlueIncidentRecord } from '../../services/ipdService';

interface CodeBlueSirenModalProps {
  isOpen: boolean;
  onClose: () => void;
  incident: CodeBlueIncidentRecord | null;
  onIncidentUpdated: () => void;
}

export const CodeBlueSirenModal: React.FC<CodeBlueSirenModalProps> = ({
  isOpen,
  onClose,
  incident,
  onIncidentUpdated,
}) => {
  const [isMuted, setIsMuted] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [cprMinutes, setCprMinutes] = useState(incident?.cprDurationMinutes || 0);
  const [shocksCount, setShocksCount] = useState(incident?.defibrillatorShocksCount || 0);
  const [resuscitationNotes, setResuscitationNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [audioContext, setAudioContext] = useState<AudioContext | null>(null);
  const oscillatorRef = useRef<OscillatorNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);

  // Resuscitation Elapsed Timer
  useEffect(() => {
    if (!isOpen || !incident || incident.status !== 'ACTIVE') return;

    const start = new Date(incident.triggeredAt).getTime();
    const updateTimer = () => {
      const now = Date.now();
      setElapsedSeconds(Math.max(0, Math.floor((now - start) / 1000)));
    };
    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [isOpen, incident]);

  // Audio Siren Synthesizer using Web Audio API
  useEffect(() => {
    if (!isOpen || isMuted || incident?.status !== 'ACTIVE') {
      stopSiren();
      return;
    }

    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(600, ctx.currentTime);

      // Oscillate frequency between 500Hz and 900Hz every 0.6s
      let toggle = false;
      const sirenInterval = setInterval(() => {
        if (ctx.state === 'running' && osc) {
          const targetFreq = toggle ? 550 : 880;
          osc.frequency.linearRampToValueAtTime(targetFreq, ctx.currentTime + 0.25);
          toggle = !toggle;
        }
      }, 350);

      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();

      setAudioContext(ctx);
      oscillatorRef.current = osc;
      gainRef.current = gain;

      return () => {
        clearInterval(sirenInterval);
        try {
          osc.stop();
          ctx.close();
        } catch (e) {
          // cleanup
        }
      };
    } catch (e) {
      console.warn('Web Audio could not auto-start', e);
    }
  }, [isOpen, isMuted, incident?.status]);

  const stopSiren = () => {
    try {
      if (oscillatorRef.current) {
        oscillatorRef.current.stop();
        oscillatorRef.current.disconnect();
        oscillatorRef.current = null;
      }
      if (audioContext && audioContext.state !== 'closed') {
        audioContext.close();
        setAudioContext(null);
      }
    } catch (e) {
      // ignore cleanup error
    }
  };

  const handleAction = async (newStatus: 'ROSC_ACHIEVED' | 'RESOLVED' | 'FALSE_ALARM' | 'DECLARED_DECEASED') => {
    if (!incident) return;
    setSaving(true);
    stopSiren();
    try {
      await ipdService.updateCodeBlue(incident.id, {
        status: newStatus,
        cprDurationMinutes: cprMinutes,
        defibrillatorShocksCount: shocksCount,
        resuscitationNotes: resuscitationNotes.trim() ? resuscitationNotes : undefined,
      });
      onIncidentUpdated();
      onClose();
    } catch (e) {
      console.error('Failed to update code blue status', e);
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen || !incident) return null;

  const formatTimer = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-2xl bg-slate-900 border-2 border-red-500/80 rounded-2xl shadow-[0_0_50px_rgba(239,68,68,0.5)] overflow-hidden">
        {/* Flashing Crash Banner */}
        <div className="bg-gradient-to-r from-red-600 via-rose-700 to-red-600 px-6 py-4 flex items-center justify-between animate-pulse">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-white/20 rounded-full animate-bounce">
              <AlertOctagon className="w-8 h-8 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 text-xs font-black uppercase tracking-wider bg-white text-red-700 rounded-md">
                  NABH CODE BLUE EMERGENCY
                </span>
                <span className="text-white/80 text-xs font-mono font-semibold">
                  {incident.incidentNumber}
                </span>
              </div>
              <h2 className="text-2xl font-black text-white tracking-wide">
                CRASH ALERT: {incident.wardName} - BED {incident.bedNumber}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsMuted(!isMuted)}
              title={isMuted ? 'Unmute Siren Audio' : 'Mute Siren Audio'}
              className="p-2 rounded-lg bg-white/20 hover:bg-white/30 text-white transition-colors"
            >
              {isMuted ? <VolumeX className="w-5 h-5 text-amber-300" /> : <Volume2 className="w-5 h-5" />}
            </button>
            <button
              onClick={() => {
                stopSiren();
                onClose();
              }}
              className="p-2 rounded-lg bg-white/20 hover:bg-white/30 text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Emergency Metadata & Live Stopwatch */}
        <div className="p-6 space-y-6">
          <div className="grid grid-cols-3 gap-4 p-4 bg-slate-800/80 rounded-xl border border-slate-700/60">
            <div>
              <p className="text-xs uppercase text-slate-400 font-semibold tracking-wider">Patient Name</p>
              <p className="text-base font-bold text-white mt-0.5">{incident.patientName}</p>
              <p className="text-xs font-mono text-cyan-400 mt-0.5">UHID: {incident.patientUhid}</p>
            </div>
            <div>
              <p className="text-xs uppercase text-slate-400 font-semibold tracking-wider">Bed & Location</p>
              <p className="text-base font-bold text-amber-400 mt-0.5">Bed {incident.bedNumber}</p>
              <p className="text-xs text-slate-400 mt-0.5">{incident.wardName} (Room {incident.roomNumber})</p>
            </div>
            <div className="text-right">
              <p className="text-xs uppercase text-slate-400 font-semibold tracking-wider">Arrest Stopwatch</p>
              <p className="text-3xl font-black font-mono text-red-400 tracking-tight mt-0.5">
                {formatTimer(elapsedSeconds)}
              </p>
              <p className="text-[11px] text-slate-400">Triggered by {incident.triggeredBy}</p>
            </div>
          </div>

          {/* Resuscitation Protocol Tracking */}
          <div className="space-y-4">
            <h4 className="text-sm font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-2">
              <Activity className="w-4 h-4 text-rose-400" />
              Bedside Resuscitation Log (ACLS Protocol)
            </h4>

            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 bg-slate-800/50 rounded-xl border border-slate-700/60">
                <label className="text-xs font-medium text-slate-300 flex items-center justify-between">
                  <span>CPR Elapsed Duration (Minutes)</span>
                  <Clock className="w-4 h-4 text-cyan-400" />
                </label>
                <div className="mt-2 flex items-center gap-3">
                  <button
                    onClick={() => setCprMinutes(Math.max(0, cprMinutes - 2))}
                    className="w-8 h-8 rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-bold"
                  >
                    -
                  </button>
                  <span className="text-2xl font-black font-mono text-white min-w-[3rem] text-center">
                    {cprMinutes}
                  </span>
                  <button
                    onClick={() => setCprMinutes(cprMinutes + 2)}
                    className="w-8 h-8 rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-bold"
                  >
                    +
                  </button>
                  <span className="text-xs text-slate-400">Cycles: {Math.floor(cprMinutes / 2)}</span>
                </div>
              </div>

              <div className="p-4 bg-slate-800/50 rounded-xl border border-slate-700/60">
                <label className="text-xs font-medium text-slate-300 flex items-center justify-between">
                  <span>Defibrillator Shocks Administered</span>
                  <Zap className="w-4 h-4 text-amber-400" />
                </label>
                <div className="mt-2 flex items-center gap-3">
                  <button
                    onClick={() => setShocksCount(Math.max(0, shocksCount - 1))}
                    className="w-8 h-8 rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-bold"
                  >
                    -
                  </button>
                  <span className="text-2xl font-black font-mono text-amber-400 min-w-[3rem] text-center">
                    {shocksCount}
                  </span>
                  <button
                    onClick={() => setShocksCount(shocksCount + 1)}
                    className="w-8 h-8 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold"
                  >
                    +
                  </button>
                  <span className="text-xs text-slate-400">Joules: 200J Biphasic</span>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Resuscitation Team Notes & Medications (Epinephrine, Amiodarone, Intubation)
              </label>
              <textarea
                value={resuscitationNotes}
                onChange={(e) => setResuscitationNotes(e.target.value)}
                placeholder="Document airway management, IV access, rhythm checks (VF/VT/PEA/Asystole), drugs given..."
                rows={3}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-red-500/50"
              />
            </div>
          </div>

          {/* Action Resolutions */}
          <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <button
              onClick={() => handleAction('FALSE_ALARM')}
              disabled={saving}
              className="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold text-slate-300 flex items-center gap-2 transition-all"
            >
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              Stand Down / False Alarm
            </button>

            <div className="flex items-center gap-2">
              <button
                onClick={() => handleAction('DECLARED_DECEASED')}
                disabled={saving}
                className="px-4 py-2.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 border border-rose-800/80 text-xs font-bold text-rose-300 flex items-center gap-2 transition-all"
              >
                <HeartCrack className="w-4 h-4 text-rose-400" />
                Declare Deceased / Expired
              </button>

              <button
                onClick={() => handleAction('ROSC_ACHIEVED')}
                disabled={saving}
                className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-2 shadow-lg shadow-emerald-900/40 transition-all"
              >
                <CheckCircle className="w-4 h-4" />
                ROSC Achieved (Spontaneous Circulation)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
