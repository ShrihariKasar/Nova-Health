import React, { useEffect, useState, useCallback } from 'react';
import {
  Sparkles, GraduationCap, Award, Calendar, CheckCircle2, Clock,
  FileText, Plus, RefreshCw, Send, AlertCircle, ChevronRight, Download
} from 'lucide-react';
import {
  hrService, APPRAISAL_STATUS_META, TRAINING_CATEGORY_LABELS,
  ENROLLMENT_STATUS_META, serverMessage
} from '../../services/hrService';
import type {
  WorkerAppraisal, TrainingEnrollment, TrainingSession
} from '../../services/hrService';

interface AppraisalTrainingPanelProps {
  onShowToast: (message: string) => void;
}

export const AppraisalTrainingSelfServicePanel: React.FC<AppraisalTrainingPanelProps> = ({ onShowToast }) => {
  const [subTab, setSubTab] = useState<'appraisals' | 'trainings'>('appraisals');
  const [loading, setLoading] = useState(true);
  const [appraisals, setAppraisals] = useState<WorkerAppraisal[]>([]);
  const [trainingsData, setTrainingsData] = useState<{ enrollments: TrainingEnrollment[]; totalCmeCredits: number; completedCount: number }>({
    enrollments: [],
    totalCmeCredits: 0,
    completedCount: 0,
  });
  const [availableSessions, setAvailableSessions] = useState<TrainingSession[]>([]);
  const [selectedAppraisal, setSelectedAppraisal] = useState<WorkerAppraisal | null>(null);
  const [selfEvalForm, setSelfEvalForm] = useState({
    selfRating: '4.0',
    selfComments: '',
  });
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [myApprs, myTrns, schedSess] = await Promise.all([
        hrService.myAppraisals(),
        hrService.myTrainings(),
        hrService.trainingSessions({ status: 'SCHEDULED' }),
      ]);
      setAppraisals(myApprs);
      setTrainingsData(myTrns);
      setAvailableSessions(schedSess);
    } catch (e) {
      onShowToast(serverMessage(e, 'Could not load appraisals and training data.'));
    } finally {
      setLoading(false);
    }
  }, [onShowToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmitSelfEval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAppraisal) return;
    setBusy(true);
    try {
      await hrService.submitSelfAppraisal(selectedAppraisal.id, selfEvalForm);
      onShowToast('Self-appraisal submitted successfully to your manager.');
      setSelectedAppraisal(null);
      await loadData();
    } catch (err) {
      onShowToast(serverMessage(err, 'Could not submit self-appraisal.'));
    } finally {
      setBusy(false);
    }
  };

  const handleSelfEnroll = async (sessionId: string) => {
    setBusy(true);
    try {
      await hrService.enrollWorker(sessionId);
      onShowToast('Enrolled in training session successfully.');
      await loadData();
    } catch (err) {
      onShowToast(serverMessage(err, 'Could not enroll in session.'));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div style={{ padding: '40px', textAlign: 'center', color: '#64748b', backgroundColor: '#ffffff', borderRadius: '16px', border: '1px solid #e2e8f0' }}>
        <RefreshCw size={24} style={{ animation: 'spin 1s linear infinite', marginBottom: '8px' }} />
        <div>Loading your appraisals and training records...</div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Sub-navigation bar */}
      <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
        <button
          onClick={() => setSubTab('appraisals')}
          style={{
            display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 16px', borderRadius: '8px',
            border: subTab === 'appraisals' ? '1px solid #7c3aed' : '1px solid #e2e8f0',
            backgroundColor: subTab === 'appraisals' ? '#faf5ff' : '#ffffff',
            color: subTab === 'appraisals' ? '#6d28d9' : '#64748b', fontWeight: 600, fontSize: '13px', cursor: 'pointer'
          }}
        >
          <Sparkles size={15} /> My Performance Appraisals ({appraisals.length})
        </button>

        <button
          onClick={() => setSubTab('trainings')}
          style={{
            display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 16px', borderRadius: '8px',
            border: subTab === 'trainings' ? '1px solid #2563eb' : '1px solid #e2e8f0',
            backgroundColor: subTab === 'trainings' ? '#eff6ff' : '#ffffff',
            color: subTab === 'trainings' ? '#1d4ed8' : '#64748b', fontWeight: 600, fontSize: '13px', cursor: 'pointer'
          }}
        >
          <GraduationCap size={15} /> My Training & CME ({trainingsData.totalCmeCredits} hrs earned)
        </button>
      </div>

      {/* ---------------------------------- TAB: APPRAISALS */}
      {subTab === 'appraisals' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {appraisals.length === 0 ? (
            <div style={{ padding: '36px', textAlign: 'center', backgroundColor: '#ffffff', borderRadius: '12px', border: '1px solid #e2e8f0', color: '#64748b' }}>
              <Sparkles size={28} style={{ color: '#94a3b8', marginBottom: '8px' }} />
              <div style={{ fontWeight: 600, color: '#334155' }}>No Active Performance Reviews</div>
              <div style={{ fontSize: '13px', marginTop: '4px' }}>You will see your review here when HR initiates an appraisal cycle.</div>
            </div>
          ) : (
            appraisals.map((a) => {
              const meta = APPRAISAL_STATUS_META[a.status] || { label: a.status, color: '#64748b', bg: '#f1f5f9', border: '#cbd5e1' };
              return (
                <div key={a.id} style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <h4 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>{a.cycleTitle}</h4>
                        <span style={{ fontSize: '11px', color: '#64748b', backgroundColor: '#f1f5f9', padding: '2px 6px', borderRadius: '4px' }}>{a.cycleCode}</span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748b', marginTop: '4px' }}>
                        Reporting Reviewer: <strong>{a.managerName || 'Assigned Department Head'}</strong>
                      </div>
                    </div>

                    <span style={{
                      fontSize: '11px', fontWeight: 600, padding: '3px 10px', borderRadius: '6px',
                      backgroundColor: meta.bg, color: meta.color, border: `1px solid ${meta.border}`
                    }}>
                      {meta.label}
                    </span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', marginTop: '6px' }}>
                    <div style={{ padding: '10px', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #f1f5f9' }}>
                      <div style={{ fontSize: '11px', color: '#64748b' }}>My Self Rating</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: a.selfRating ? '#2563eb' : '#94a3b8' }}>
                        {a.selfRating !== null ? `${a.selfRating} / 5.0` : 'Pending'}
                      </div>
                    </div>
                    <div style={{ padding: '10px', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #f1f5f9' }}>
                      <div style={{ fontSize: '11px', color: '#64748b' }}>Manager Rating</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: a.managerRating ? '#7c3aed' : '#94a3b8' }}>
                        {a.managerRating !== null ? `${a.managerRating} / 5.0` : 'Pending'}
                      </div>
                    </div>
                    <div style={{ padding: '10px', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #f1f5f9' }}>
                      <div style={{ fontSize: '11px', color: '#64748b' }}>Final Signed Rating</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: a.finalRating ? '#16a34a' : '#94a3b8' }}>
                        {a.finalRating !== null ? `${a.finalRating} / 5.0` : 'Pending'}
                      </div>
                    </div>
                  </div>

                  {a.selfComments && (
                    <div style={{ fontSize: '13px', color: '#334155', backgroundColor: '#f8fafc', padding: '10px 12px', borderRadius: '6px' }}>
                      <strong>My Self Evaluation:</strong> {a.selfComments}
                    </div>
                  )}

                  {a.developmentPlan && (
                    <div style={{ fontSize: '13px', color: '#166534', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', padding: '10px 12px', borderRadius: '6px' }}>
                      <strong>Manager Development Plan:</strong> {a.developmentPlan}
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                    {a.status !== 'FINALIZED' && (
                      <button
                        onClick={() => {
                          setSelectedAppraisal(a);
                          setSelfEvalForm({
                            selfRating: String(a.selfRating || '4.0'),
                            selfComments: a.selfComments || '',
                          });
                        }}
                        style={{
                          padding: '6px 14px', borderRadius: '6px', border: 'none', backgroundColor: '#2563eb',
                          color: '#ffffff', fontSize: '12px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px'
                        }}
                      >
                        <Send size={13} /> {a.status === 'PENDING_SELF' ? 'Submit Self-Appraisal' : 'Update Reflections'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ---------------------------------- TAB: TRAININGS */}
      {subTab === 'trainings' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Summary Strip */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px' }}>
            <div style={{ backgroundColor: '#ffffff', padding: '16px', borderRadius: '12px', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: '14px' }}>
              <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb' }}>
                <Award size={22} />
              </div>
              <div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>Certified CME Credits Earned</div>
                <div style={{ fontSize: '22px', fontWeight: 700, color: '#0f172a' }}>{trainingsData.totalCmeCredits} Credit Hours</div>
              </div>
            </div>

            <div style={{ backgroundColor: '#ffffff', padding: '16px', borderRadius: '12px', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: '14px' }}>
              <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: '#ecfdf5', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#059669' }}>
                <CheckCircle2 size={22} />
              </div>
              <div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>Accredited Programs Completed</div>
                <div style={{ fontSize: '22px', fontWeight: 700, color: '#0f172a' }}>{trainingsData.completedCount} Courses</div>
              </div>
            </div>
          </div>

          {/* Enrolled Courses */}
          <div style={{ backgroundColor: '#ffffff', borderRadius: '12px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
            <div style={{ padding: '14px 18px', borderBottom: '1px solid #f1f5f9', fontWeight: 600, fontSize: '14px', color: '#0f172a' }}>
              My Training History & Certifications
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
              <thead>
                <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                  <th style={{ padding: '10px 14px' }}>Course / Program</th>
                  <th style={{ padding: '10px 14px' }}>Session Code</th>
                  <th style={{ padding: '10px 14px' }}>Date</th>
                  <th style={{ padding: '10px 14px' }}>Status</th>
                  <th style={{ padding: '10px 14px' }}>CME Hours</th>
                  <th style={{ padding: '10px 14px', textAlign: 'right' }}>Certificate</th>
                </tr>
              </thead>
              <tbody>
                {trainingsData.enrollments.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: '24px', textAlign: 'center', color: '#64748b' }}>
                      You have not enrolled in any hospital training sessions yet.
                    </td>
                  </tr>
                ) : (
                  trainingsData.enrollments.map((enr) => {
                    const meta = ENROLLMENT_STATUS_META[enr.status] || { label: enr.status, color: '#64748b', bg: '#f1f5f9', border: '#cbd5e1' };
                    return (
                      <tr key={enr.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '10px 14px', fontWeight: 600, color: '#0f172a' }}>
                          {enr.programTitle}
                          <div style={{ fontSize: '11px', color: '#64748b' }}>{TRAINING_CATEGORY_LABELS[enr.programCategory] || enr.programCategory}</div>
                        </td>
                        <td style={{ padding: '10px 14px', color: '#64748b' }}>{enr.sessionCode}</td>
                        <td style={{ padding: '10px 14px', color: '#475569' }}>
                          {new Date(enr.startDatetime).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </td>
                        <td style={{ padding: '10px 14px' }}>
                          <span style={{
                            fontSize: '11px', fontWeight: 600, padding: '2px 6px', borderRadius: '4px',
                            backgroundColor: meta.bg, color: meta.color, border: `1px solid ${meta.border}`
                          }}>
                            {meta.label}
                          </span>
                        </td>
                        <td style={{ padding: '10px 14px', fontWeight: 600, color: enr.status === 'PASSED' ? '#059669' : '#94a3b8' }}>
                          {enr.creditHours} hrs
                        </td>
                        <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                          {enr.certificateNumber ? (
                            <span style={{ fontSize: '11px', color: '#047857', backgroundColor: '#ecfdf5', padding: '3px 8px', borderRadius: '4px', fontWeight: 600 }}>
                              {enr.certificateNumber}
                            </span>
                          ) : (
                            <span style={{ color: '#94a3b8', fontSize: '12px' }}>—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Available Sessions to Enroll */}
          <div style={{ backgroundColor: '#ffffff', borderRadius: '12px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
            <div style={{ padding: '14px 18px', borderBottom: '1px solid #f1f5f9', fontWeight: 600, fontSize: '14px', color: '#0f172a' }}>
              Upcoming Hospital Sessions Open for Self-Enrollment
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {availableSessions.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
                  No upcoming scheduled sessions available right now.
                </div>
              ) : (
                availableSessions.map((s) => (
                  <div key={s.id} style={{ padding: '14px 18px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a' }}>{s.programTitle}</div>
                      <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                        Session: <strong>{s.sessionCode}</strong> · Faculty: {s.trainerName} · Venue: {s.venue}
                      </div>
                      <div style={{ fontSize: '12px', color: '#475569', marginTop: '2px' }}>
                        📅 {new Date(s.startDatetime).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} · Available Seats: <strong>{s.availableSeats}</strong> of {s.maxSeats}
                      </div>
                    </div>
                    <button
                      onClick={() => handleSelfEnroll(s.id)}
                      disabled={busy || s.availableSeats === 0}
                      style={{
                        padding: '7px 14px', backgroundColor: s.availableSeats > 0 ? '#2563eb' : '#94a3b8',
                        color: '#ffffff', border: 'none', borderRadius: '6px', fontSize: '12px', fontWeight: 600,
                        cursor: s.availableSeats > 0 ? 'pointer' : 'not-allowed'
                      }}
                    >
                      {s.availableSeats > 0 ? 'Enroll in Session' : 'Seats Full'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---------------------------------- MODAL: SUBMIT SELF-APPRAISAL */}
      {selectedAppraisal && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15, 23, 42, 0.6)',
          backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px'
        }}>
          <div style={{ backgroundColor: '#ffffff', borderRadius: '16px', maxWidth: '560px', width: '100%', padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)' }}>
            <div>
              <h3 style={{ margin: '0 0 4px 0', fontSize: '17px', fontWeight: 700, color: '#0f172a' }}>
                Self-Appraisal Evaluation
              </h3>
              <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
                {selectedAppraisal.cycleTitle} [{selectedAppraisal.cycleCode}]
              </p>
            </div>

            <form onSubmit={handleSubmitSelfEval} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                  Self-Rating Score (1.0 to 5.0)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="1.0"
                  max="5.0"
                  value={selfEvalForm.selfRating}
                  onChange={(e) => setSelfEvalForm({ ...selfEvalForm, selfRating: e.target.value })}
                  style={{ width: '100%', height: '38px', padding: '0 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '14px', fontWeight: 600 }}
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                  Self-Reflections, Key Clinical / Work Achievements & Goals
                </label>
                <textarea
                  rows={4}
                  value={selfEvalForm.selfComments}
                  onChange={(e) => setSelfEvalForm({ ...selfEvalForm, selfComments: e.target.value })}
                  placeholder="Describe your contributions, shift reliability, patient care quality, and professional milestones during this cycle..."
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }}
                  required
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setSelectedAppraisal(null)}
                  style={{ padding: '8px 16px', backgroundColor: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '13px', fontWeight: 600, color: '#475569', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  style={{ padding: '8px 18px', backgroundColor: '#2563eb', border: 'none', borderRadius: '8px', fontSize: '13px', fontWeight: 600, color: '#ffffff', cursor: 'pointer' }}
                >
                  {busy ? 'Submitting...' : 'Submit to Manager'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
