import React, { useEffect, useRef, useState, useMemo, useCallback, memo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  SafeAreaView,
  Animated,
  Easing,
  ActivityIndicator,
} from 'react-native';
import * as TTS from '../lib/tts';
import { Haptics } from 'expo-haptics';
import { isRecordingActive } from '../lib/recorder';

import type {
  PipelineResult,
  PipelineError,
  ModelProgress,
  ModelInfo,
  LogEntry,
  ModelRunnerInfo,
} from '../types';
import {
  PipelineState,
  ModelDownloadState,
} from '../types';

interface RecordScreenProps {
  pipelineState: PipelineState;
  modelDownloadState: ModelDownloadState;
  modelProgress: ModelProgress[];
  result: PipelineResult | null;
  error: PipelineError | null;
  statusMessage: string;
  logs: LogEntry[];
  modelRunners: ModelRunnerInfo;
  selectedAsrModel: ModelInfo;
  selectedLlmModel: ModelInfo;
  asrModelChoices: { label: string; modelInfo: ModelInfo }[];
  llmModelChoices: { label: string; modelInfo: ModelInfo }[];
  onRecordPress: () => void;
  onStopPress: () => void;
  onReset: () => void;
  onClearError: () => void;
  onRetryDownload: () => void;
  onClearLogs: () => void;
  onSetAsrModel: (model: ModelInfo) => void;
  onSetLlmModel: (model: ModelInfo) => void;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatSpeed(bps: number): string {
  if (bps === 0) return '--';
  if (bps < 1024) return `${bps} B/s`;
  if (bps < 1024 * 1024) return `${(bps / 1024).toFixed(0)} KB/s`;
  return `${(bps / 1024 / 1024).toFixed(1)} MB/s`;
}

function formatETA(seconds: number): string {
  if (seconds <= 0) return '--';
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s}s`;
}

const COLORS = {
  bg: '#0A0A0F',
  surface: '#16161E',
  card: '#1E1E2A',
  accent: '#FF3B30',
  accentDim: '#FF3B3066',
  green: '#34D399',
  yellow: '#FBBF24',
  blue: '#60A5FA',
  gray: '#6B7280',
  text: '#F1F1F6',
  textDim: '#9CA3AF',
  border: '#2A2A3A',
  amber: '#D97706',
};

const LOG_COLORS: Record<LogEntry['level'], string> = {
  info: COLORS.blue,
  warn: COLORS.yellow,
  error: COLORS.accent,
  success: COLORS.green,
};

function Section({ title, items, icon, checkbox }: {
  title: string;
  items: string[];
  icon?: string;
  checkbox?: boolean;
}) {
  if (!items || items.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>
        {icon ? `${icon} ` : ''}{title}
      </Text>
      {items.map((item, i) => (
        <Text key={i} style={styles.bullet}>
          {checkbox ? '☐ ' : '• '}{item}
        </Text>
      ))}
    </View>
  );
}

interface ProgressCardProps {
  modelKey: 'whisper' | 'llm';
  percent: number;
  bytesWritten: number;
  totalBytes: number;
  speedBps: number;
  etaSeconds: number;
}

const ProgressCard = memo(function ProgressCard({
  modelKey,
  percent,
  bytesWritten,
  totalBytes,
  speedBps,
  etaSeconds,
}: ProgressCardProps) {
  const label = modelKey === 'whisper' ? '🎙 ASR' : '🧠 LLM';
  const widthStyle = useMemo(() => ({ width: `${percent}%` as const }), [percent]);
  return (
    <View style={styles.progressCard}>
      <View style={styles.progressHeader}>
        <Text style={styles.progressName}>{label}</Text>
        <Text style={styles.progressPercent}>{percent}%</Text>
      </View>
      <View style={styles.progressBarBg}>
        <View style={[styles.progressBarFill, widthStyle]} />
      </View>
      <View style={styles.progressFooter}>
        <Text style={styles.progressDetail}>
          📥 {formatSpeed(speedBps)}
        </Text>
        <Text style={styles.progressDetail}>
          {formatBytes(bytesWritten)} / {formatBytes(totalBytes)}
        </Text>
        <Text style={styles.progressDetail}>
          ⏱ {formatETA(etaSeconds)}
        </Text>
      </View>
    </View>
  );
}, (prev, next) => {
  return (
    prev.modelKey === next.modelKey &&
    prev.percent === next.percent &&
    prev.bytesWritten === next.bytesWritten &&
    prev.totalBytes === next.totalBytes &&
    prev.speedBps === next.speedBps &&
    prev.etaSeconds === next.etaSeconds
  );
});

export default function RecordScreen({
  pipelineState,
  modelDownloadState,
  modelProgress,
  result,
  error,
  statusMessage,
  logs,
  modelRunners,
  selectedAsrModel,
  selectedLlmModel,
  asrModelChoices,
  llmModelChoices,
  onRecordPress,
  onStopPress,
  onReset,
  onClearError,
  onRetryDownload,
  onClearLogs,
  onSetAsrModel,
  onSetLlmModel,
}: RecordScreenProps) {
  const [showLogs, setShowLogs] = useState(true);
  const [showTranscript, setShowTranscript] = useState(false);
  const [showAsrPicker, setShowAsrPicker] = useState(false);
  const [showLlmPicker, setShowLlmPicker] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const speakPollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (pipelineState === PipelineState.Recording) {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 0.4,
            duration: 800,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 800,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      );
      loop.start();

      // 🎯 HAPTIC: Subtle pulse every 2 seconds during recording
      const hapticInterval = setInterval(async () => {
        if (isRecordingActive()) {
          await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }
      }, 2000);

      return () => {
        loop.stop();
        clearInterval(hapticInterval);
      };
    } else {
      pulseAnim.setValue(1);
    }
  }, [pipelineState, pulseAnim]);

  useEffect(() => {
    const poll = async () => {
      if (isSpeaking) {
        const stillSpeaking = await TTS.isSpeaking();
        if (!stillSpeaking) {
          setIsSpeaking(false);
        } else {
          speakPollRef.current = setTimeout(poll, 500);
        }
      }
    };
    if (isSpeaking) {
      speakPollRef.current = setTimeout(poll, 500);
    }
    return () => {
      if (speakPollRef.current) clearTimeout(speakPollRef.current);
    };
  }, [isSpeaking]);

  const handleSpeak = () => {
    if (isSpeaking) {
      TTS.stopSpeaking();
      setIsSpeaking(false);
    } else if (result?.summary) {
      TTS.speakSummary(result.summary);
      setIsSpeaking(true);
    }
  };

  const isDownloading = modelDownloadState === ModelDownloadState.Downloading ||
    modelDownloadState === ModelDownloadState.Checking;
  const isIdle = pipelineState === PipelineState.Idle;
  const isRecording = pipelineState === PipelineState.Recording;
  const isProcessing = pipelineState === PipelineState.Transcribing ||
    pipelineState === PipelineState.Summarizing;
  const isComplete = pipelineState === PipelineState.Complete;
  const isErrored = pipelineState === PipelineState.Error;

  const overallPercent = useMemo(() => {
    const totalExpectedBytes = (selectedAsrModel?.expectedSize ?? 0) + (selectedLlmModel?.expectedSize ?? 0);
    if (totalExpectedBytes <= 0) return 0;
    const writtenBytes = modelProgress.reduce((s, p) => s + p.bytesWritten, 0);
    return Math.min(100, Math.round((writtenBytes / totalExpectedBytes) * 100));
  }, [modelProgress, selectedAsrModel, selectedLlmModel]);

  const handleSetAsrOpen = useCallback(() => setShowAsrPicker((v) => !v), []);
  const handleSetLlmOpen = useCallback(() => setShowLlmPicker((v) => !v), []);
  const handleToggleLogs = useCallback(() => setShowLogs((v) => !v), []);
  const handleToggleTranscript = useCallback(() => setShowTranscript((v) => !v), []);

  const renderResult = () => {
    if (!result) return null;

    const s = result;

    return (
      <ScrollView
        style={styles.resultContainer}
        contentContainerStyle={styles.resultContent}
        showsVerticalScrollIndicator={true}
      >
        {/* Title */}
        <Text style={styles.resultTitle}>{s.title || 'Meeting Summary'}</Text>

        {/* Speakers */}
        {(s.speaker1 || s.speaker2) && (
          <View style={styles.speakerBox}>
            {s.speaker1 ? <Text style={styles.speakerText}>Speaker 1: {s.speaker1}</Text> : null}
            {s.speaker2 ? <Text style={styles.speakerText}>Speaker 2: {s.speaker2}</Text> : null}
          </View>
        )}

        {/* Interaction type + tone */}
        {(s.interactionType || s.tone) && (
          <Text style={styles.metaText}>
            {s.interactionType || ''}{s.interactionType && s.tone ? ' · ' : ''}{s.tone || ''}
          </Text>
        )}

        {/* Contact Info */}
        {s.contactInfo && s.contactInfo.length > 0 && (
          <View style={styles.contactBox}>
            <Text style={styles.contactTitle}>📞 Info Extracted</Text>
            {s.contactInfo.map((c, i) => (
              <Text key={i} style={styles.contactItem}>{c}</Text>
            ))}
          </View>
        )}

        {/* Meeting Details */}
        {s.meetingDetails && (
          <View style={styles.meetingDetailsBox}>
            {s.meetingDetails.dates_or_times?.length ? (
              <Text style={styles.detailText}>🕐 {s.meetingDetails.dates_or_times.join(', ')}</Text>
            ) : null}
            {s.meetingDetails.locations?.length ? (
              <Text style={styles.detailText}>📍 {s.meetingDetails.locations.join(', ')}</Text>
            ) : null}
            {s.meetingDetails.platforms?.length ? (
              <Text style={styles.detailText}>🔗 {s.meetingDetails.platforms.join(', ')}</Text>
            ) : null}
          </View>
        )}

        <Section title="Key Points" items={s.keyPoints} icon="📌" />
        <Section title="Decisions" items={s.decisions} icon="✅" />
        <Section title="Action Items" items={s.actionItems} icon="⚡" checkbox />
        <Section title="Open Questions" items={s.openQuestions} icon="❓" />

        {/* Phones / Emails / Dates */}
        {s.phoneNumbers?.length > 0 && (
          <Section title="Phone Numbers" items={s.phoneNumbers} icon="📞" />
        )}
        {s.emails?.length > 0 && (
          <Section title="Emails" items={s.emails} icon="📧" />
        )}
        {s.importantDates?.length > 0 && (
          <Section title="Important Dates" items={s.importantDates} icon="📅" />
        )}

        {/* Summary */}
        {s.summary ? (
          <View style={styles.summaryBox}>
            <Text style={styles.summaryTitle}>📝 Summary</Text>
            <Text style={styles.summaryText}>{s.summary}</Text>
          </View>
        ) : null}

        {/* TTS */}
        <TouchableOpacity
          style={[styles.ttsBtn, isSpeaking && styles.ttsBtnActive]}
          onPress={handleSpeak}
        >
          <Text style={styles.ttsBtnText}>
            {isSpeaking ? '🛑 Stop' : '🔊 Listen'}
          </Text>
        </TouchableOpacity>

        {/* Full Transcript */}
        <View style={styles.section}>
          <TouchableOpacity
            onPress={handleToggleTranscript}
            style={styles.transcriptToggle}
          >
            <Text style={styles.sectionTitle}>
              {showTranscript ? '▼' : '▶'} Full Transcript
            </Text>
          </TouchableOpacity>
          {showTranscript && (
            <Text style={styles.transcriptText}>{s.transcript}</Text>
          )}
        </View>

        {/* Timing */}
        {(s.transcriptionMs || s.summarizationMs) && (
          <View style={styles.timingRow}>
            {s.audioDurationSec > 0 && (
              <Text style={styles.timingText}>🎤 {s.audioDurationSec}s</Text>
            )}
            {s.transcriptionMs && (
              <Text style={styles.timingText}>⚡ {s.transcriptionMs}ms</Text>
            )}
            {s.summarizationMs && (
              <Text style={styles.timingText}>🧠 {s.summarizationMs}ms</Text>
            )}
          </View>
        )}

        <TouchableOpacity style={styles.resetBtn} onPress={onReset}>
          <Text style={styles.resetBtnText}>Record Another</Text>
        </TouchableOpacity>
      </ScrollView>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      {isDownloading && (
        <View style={styles.downloadContainer}>
          <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }]} />
          <View style={styles.downloadOverlay}>
            <Text style={styles.downloadTitle}>
              {modelDownloadState === ModelDownloadState.Checking
                ? 'Checking models...'
                : '🚀 Preparing Voice Agent'}
            </Text>
            <Text style={styles.downloadSubtitle}>
              One-time download on first launch
            </Text>

            {modelProgress.map((mp) => (
              <ProgressCard
                key={mp.modelKey}
                modelKey={mp.modelKey}
                percent={mp.percent}
                bytesWritten={mp.bytesWritten}
                totalBytes={mp.totalBytes}
                speedBps={mp.speedBps ?? 0}
                etaSeconds={mp.etaSeconds ?? 0}
              />
            ))}

            {overallPercent > 0 && (
              <View style={styles.overallRow}>
                <Text style={styles.overallText}>
                  Overall: {overallPercent}%
                </Text>
              </View>
            )}
          </View>
        </View>
      )}

      {!isDownloading && (
        <View style={styles.mainContainer}>
          {/* Model Selection Bar */}
          <View style={styles.modelBar}>
            <TouchableOpacity
              style={styles.modelPicker}
              onPress={handleSetAsrOpen}
            >
              <Text style={styles.modelPickerLabel}>ASR</Text>
              <Text style={styles.modelPickerValue}>{selectedAsrModel.diskSizeMB}MB</Text>
            </TouchableOpacity>
            <Text style={styles.modelArrow}>→</Text>
            <TouchableOpacity
              style={styles.modelPicker}
              onPress={handleSetLlmOpen}
            >
              <Text style={styles.modelPickerLabel}>LLM</Text>
              <Text style={styles.modelPickerValue}>{selectedLlmModel.diskSizeMB}MB</Text>
            </TouchableOpacity>
          </View>

          {/* ASR Picker Dropdown */}
          {showAsrPicker && (
            <View style={styles.pickerDropdown}>
              {asrModelChoices.map((choice, i) => (
                <TouchableOpacity
                  key={i}
                  style={[
                    styles.pickerItem,
                    choice.modelInfo.filename === selectedAsrModel.filename && styles.pickerItemActive,
                  ]}
                  onPress={() => {
                    onSetAsrModel(choice.modelInfo);
                    setShowAsrPicker(false);
                  }}
                >
                  <Text style={styles.pickerItemText}>{choice.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* LLM Picker Dropdown */}
          {showLlmPicker && (
            <View style={styles.pickerDropdown}>
              {llmModelChoices.map((choice, i) => (
                <TouchableOpacity
                  key={i}
                  style={[
                    styles.pickerItem,
                    choice.modelInfo.filename === selectedLlmModel.filename && styles.pickerItemActive,
                  ]}
                  onPress={() => {
                    onSetLlmModel(choice.modelInfo);
                    setShowLlmPicker(false);
                  }}
                >
                  <Text style={styles.pickerItemText}>{choice.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Runner Info */}
          <Text style={styles.runnerInfo}>
            {modelRunners.asr.name} → {modelRunners.llm.name}
          </Text>

          <Text style={styles.statusText}>{statusMessage}</Text>

          {isComplete && renderResult()}

          {!isComplete && (
            <View style={styles.buttonArea}>
              {isRecording ? (
                <Animated.View style={{ opacity: pulseAnim }}>
                  <TouchableOpacity
                    style={styles.stopBtn}
                    onPress={onStopPress}
                    activeOpacity={0.8}
                  >
                    <View style={styles.stopIcon} />
                  </TouchableOpacity>
                </Animated.View>
              ) : isProcessing ? (
                <View style={styles.processingArea}>
                  <ActivityIndicator size="large" color={COLORS.accent} />
                  <Text style={styles.processingText}>
                    {pipelineState === PipelineState.Transcribing
                      ? 'Transcribing...'
                      : 'Summarizing...'}
                  </Text>
                  <Text style={styles.processingHint}>
                    Running on-device AI models
                  </Text>
                </View>
              ) : isErrored && error ? (
                <View style={styles.errorArea}>
                  <Text style={styles.errorIcon}>⚠️</Text>
                  <Text style={styles.errorMsg}>{error.message}</Text>
                  <TouchableOpacity
                    style={styles.retryBtn}
                    onPress={onClearError}
                  >
                    <Text style={styles.retryBtnText}>Try Again</Text>
                  </TouchableOpacity>
                  {error.step === 'model_prep' && (
                    <TouchableOpacity
                      style={[styles.retryBtn, { marginTop: 8 }]}
                      onPress={onRetryDownload}
                    >
                      <Text style={styles.retryBtnText}>Retry Download</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                <View style={styles.idleArea}>
                  <TouchableOpacity
                    style={styles.recordBtn}
                    onPress={onRecordPress}
                    activeOpacity={0.8}
                  >
                    <View style={styles.recordBtnInner} />
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}

          {/* Log Viewer */}
          <View style={styles.logContainer}>
            <TouchableOpacity
              style={styles.logToggle}
              onPress={handleToggleLogs}
            >
              <Text style={styles.logToggleText}>
                {showLogs ? '▼' : '▶'} Logs ({logs.length})
              </Text>
              <TouchableOpacity onPress={onClearLogs} style={styles.clearLogBtn}>
                <Text style={styles.clearLogText}>Clear</Text>
              </TouchableOpacity>
            </TouchableOpacity>

            {showLogs && (
              <ScrollView style={styles.logList}>
                {logs.length === 0 ? (
                  <Text style={styles.logEmpty}>Waiting for activity...</Text>
                ) : (
                  logs.map((log) => (
                    <View key={log.id} style={styles.logLine}>
                      <Text style={[styles.logTime, { color: COLORS.textDim }]}>
                        {log.timestamp}
                      </Text>
                      <Text style={[styles.logMsg, { color: LOG_COLORS[log.level] }]}>
                        {log.message}
                      </Text>
                    </View>
                  ))
                )}
              </ScrollView>
            )}
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },

  downloadContainer: {
    flex: 1,
    backgroundColor: '#000',
  },
  downloadOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingBottom: 60,
  },
  downloadTitle: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 8,
  },
  downloadSubtitle: {
    color: COLORS.textDim,
    fontSize: 13,
    marginBottom: 28,
    textAlign: 'center',
  },
  progressCard: {
    width: '100%',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  progressName: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  progressPercent: {
    color: COLORS.accent,
    fontSize: 14,
    fontWeight: '700',
  },
  progressBarBg: {
    height: 6,
    backgroundColor: COLORS.card,
    borderRadius: 3,
    overflow: 'hidden',
    marginBottom: 8,
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: COLORS.accent,
    borderRadius: 3,
  },
  progressFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  progressDetail: {
    color: COLORS.textDim,
    fontSize: 11,
    fontFamily: 'monospace',
  },
  overallRow: {
    marginTop: 8,
  },
  overallText: {
    color: COLORS.textDim,
    fontSize: 12,
  },

  mainContainer: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 4,
  },

  // Model Bar
  modelBar: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
    gap: 8,
  },
  modelPicker: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  modelPickerLabel: {
    color: COLORS.textDim,
    fontSize: 10,
    fontWeight: '600',
  },
  modelPickerValue: {
    color: COLORS.blue,
    fontSize: 10,
    fontFamily: 'monospace',
  },
  modelArrow: {
    color: COLORS.textDim,
    fontSize: 12,
  },
  pickerDropdown: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 4,
    overflow: 'hidden',
  },
  pickerItem: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  pickerItemActive: {
    backgroundColor: COLORS.card,
  },
  pickerItemText: {
    color: COLORS.text,
    fontSize: 12,
  },

  runnerInfo: {
    color: COLORS.textDim,
    fontSize: 9,
    fontFamily: 'monospace',
    textAlign: 'center',
    marginBottom: 2,
  },
  statusText: {
    color: COLORS.textDim,
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 8,
    minHeight: 20,
  },

  buttonArea: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },

  idleArea: {
    alignItems: 'center',
    gap: 16,
  },

  recordBtn: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.accent,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: COLORS.accent,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 20,
    elevation: 10,
  },
  recordBtnInner: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.accent,
    borderWidth: 3,
    borderColor: '#FFF',
  },
  stopBtn: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.accent,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: COLORS.accent,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 20,
    elevation: 10,
  },
  stopIcon: {
    width: 28,
    height: 28,
    borderRadius: 4,
    backgroundColor: '#FFF',
  },

  processingArea: {
    alignItems: 'center',
  },
  processingText: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginTop: 16,
  },
  processingHint: {
    color: COLORS.textDim,
    fontSize: 12,
    marginTop: 4,
  },

  errorArea: {
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  errorIcon: {
    fontSize: 40,
    marginBottom: 12,
  },
  errorMsg: {
    color: COLORS.accent,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 16,
  },
  retryBtn: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: 32,
    paddingVertical: 12,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.accent,
  },
  retryBtnText: {
    color: COLORS.accent,
    fontSize: 15,
    fontWeight: '600',
  },

  // Result
  resultContainer: {
    flex: 1,
    marginBottom: 4,
  },
  resultContent: {
    paddingBottom: 20,
    paddingTop: 4,
  },
  resultTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
  },
  speakerBox: {
    backgroundColor: COLORS.surface,
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  speakerText: {
    color: COLORS.textDim,
    fontSize: 13,
    marginBottom: 2,
  },
  metaText: {
    color: COLORS.textDim,
    fontSize: 12,
    fontStyle: 'italic',
    marginBottom: 8,
  },
  contactBox: {
    backgroundColor: COLORS.surface,
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.amber,
  },
  contactTitle: {
    color: COLORS.amber,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
  },
  contactItem: {
    color: COLORS.text,
    fontSize: 13,
  },
  meetingDetailsBox: {
    marginBottom: 8,
    gap: 2,
  },
  detailText: {
    color: COLORS.textDim,
    fontSize: 11,
  },
  summaryBox: {
    backgroundColor: COLORS.surface,
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.blue,
  },
  summaryTitle: {
    color: COLORS.blue,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
  },
  summaryText: {
    color: COLORS.text,
    fontSize: 13,
    lineHeight: 18,
  },
  ttsBtn: {
    backgroundColor: COLORS.surface,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.blue,
    alignSelf: 'flex-start',
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  ttsBtnActive: {
    borderColor: COLORS.accent,
    backgroundColor: COLORS.accentDim,
  },
  ttsBtnText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
  },
  section: {
    marginBottom: 12,
  },
  sectionTitle: {
    color: COLORS.textDim,
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  bullet: {
    color: COLORS.text,
    fontSize: 14,
    lineHeight: 20,
    paddingLeft: 4,
    marginBottom: 2,
  },
  transcriptToggle: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  transcriptText: {
    color: COLORS.textDim,
    fontSize: 12,
    lineHeight: 18,
    fontFamily: 'monospace',
    marginTop: 4,
  },
  timingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    marginBottom: 8,
  },
  timingText: {
    color: COLORS.textDim,
    fontSize: 11,
    fontFamily: 'monospace',
  },
  resetBtn: {
    backgroundColor: COLORS.accent,
    paddingVertical: 14,
    borderRadius: 28,
    alignItems: 'center',
  },
  resetBtnText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '700',
  },

  // Logs
  logContainer: {
    maxHeight: 140,
    marginBottom: 4,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  logToggle: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  logToggleText: {
    color: COLORS.textDim,
    fontSize: 11,
    fontFamily: 'monospace',
  },
  clearLogBtn: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  clearLogText: {
    color: COLORS.gray,
    fontSize: 10,
  },
  logList: {
    flex: 1,
  },
  logLine: {
    flexDirection: 'row',
    paddingVertical: 1,
    paddingHorizontal: 4,
  },
  logTime: {
    fontSize: 9,
    fontFamily: 'monospace',
    marginRight: 6,
    minWidth: 60,
  },
  logMsg: {
    fontSize: 10,
    fontFamily: 'monospace',
    flexShrink: 1,
  },
  logEmpty: {
    color: COLORS.textDim,
    fontSize: 11,
    textAlign: 'center',
    paddingVertical: 8,
  },
});
