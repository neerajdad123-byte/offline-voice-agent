/* ============================================================
 * RecordScreen — Main UI for Voice Agent V1
 *
 * Shows:
 *   - Red record/stop button
 *   - Video background during model download
 *   - Download progress with speed + ETA
 *   - Real-time in-app log viewer
 *   - Summary result with phones, emails, dates
 * ============================================================ */

import React, { useEffect, useRef, useState } from 'react';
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
  FlatList,
} from 'react-native';
import { Video, ResizeMode } from 'expo-av';

import type {
  PipelineResult,
  PipelineError,
  ModelProgress,
  LogEntry,
} from '../types';
import {
  PipelineState,
  ModelDownloadState,
  MODEL_RUNNERS,
} from '../types';

// ── Props ──────────────────────────────────────────────────

interface RecordScreenProps {
  pipelineState: PipelineState;
  modelDownloadState: ModelDownloadState;
  modelProgress: ModelProgress[];
  result: PipelineResult | null;
  error: PipelineError | null;
  statusMessage: string;
  logs: LogEntry[];
  modelRunners: typeof MODEL_RUNNERS;
  onRecordPress: () => void;
  onStopPress: () => void;
  onReset: () => void;
  onClearError: () => void;
  onRetryDownload: () => void;
  onClearLogs: () => void;
}

// ── Helpers ─────────────────────────────────────────────────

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

function timestamp(): string {
  return new Date().toTimeString().slice(0, 8);
}

// ── Color Theme ─────────────────────────────────────────────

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
};

// ── Log Colors ──────────────────────────────────────────────

const LOG_COLORS: Record<LogEntry['level'], string> = {
  info: COLORS.blue,
  warn: COLORS.yellow,
  error: COLORS.accent,
  success: COLORS.green,
};

// ── Component ───────────────────────────────────────────────

export default function RecordScreen({
  pipelineState,
  modelDownloadState,
  modelProgress,
  result,
  error,
  statusMessage,
  logs,
  modelRunners,
  onRecordPress,
  onStopPress,
  onReset,
  onClearError,
  onRetryDownload,
  onClearLogs,
}: RecordScreenProps) {
  const [showLogs, setShowLogs] = useState(true);
  const logListRef = useRef<FlatList>(null);
  const pulseAnim = useRef(new Animated.Value(1)).current;

  // Auto-fade logs
  useEffect(() => {
    if (logListRef.current && logs.length > 0) {
      setTimeout(() => logListRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }, [logs.length]);

  // Pulse animation for recording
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
      return () => loop.stop();
    } else {
      pulseAnim.setValue(1);
    }
  }, [pipelineState, pulseAnim]);

  // ── States ──────────────────────────────────────────────────

  const isDownloading = modelDownloadState === ModelDownloadState.Downloading ||
    modelDownloadState === ModelDownloadState.Checking;
  const isIdle = pipelineState === PipelineState.Idle;
  const isRecording = pipelineState === PipelineState.Recording;
  const isProcessing = pipelineState === PipelineState.Transcribing ||
    pipelineState === PipelineState.Summarizing;
  const isComplete = pipelineState === PipelineState.Complete;
  const isErrored = pipelineState === PipelineState.Error;

  const totalModelCount = modelRunners.asr && modelRunners.llm ? 2 : 0;
  const overallPercent = modelProgress.length > 0
    ? Math.round(
        modelProgress.reduce((s, p) => s + p.percent, 0) / totalModelCount
      )
    : 0;

  // ── Render: Log Entry ──────────────────────────────────────

  const renderLogItem = ({ item }: { item: LogEntry }) => (
    <View style={styles.logLine}>
      <Text style={[styles.logTime, { color: COLORS.textDim }]}>
        {item.timestamp}
      </Text>
      <Text style={[styles.logMsg, { color: LOG_COLORS[item.level] }]}>
        {item.message}
      </Text>
    </View>
  );

  // ── Render: Result Section ──────────────────────────────────

  const renderResult = () => {
    if (!result) return null;

    return (
      <ScrollView
        style={styles.resultContainer}
        contentContainerStyle={styles.resultContent}
      >
        {/* Summary */}
        <Text style={styles.resultTitle}>{result.summary}</Text>

        {/* Key Points */}
        {result.keyPoints.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>📌 Key Points</Text>
            {result.keyPoints.map((p, i) => (
              <Text key={i} style={styles.bullet}>• {p}</Text>
            ))}
          </View>
        )}

        {/* Decisions */}
        {result.decisions.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>✅ Decisions</Text>
            {result.decisions.map((d, i) => (
              <Text key={i} style={styles.bullet}>→ {d}</Text>
            ))}
          </View>
        )}

        {/* Action Items */}
        {result.actionItems.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>⚡ Action Items</Text>
            {result.actionItems.map((a, i) => (
              <Text key={i} style={styles.bullet}>► {a}</Text>
            ))}
          </View>
        )}

        {/* Phone Numbers */}
        {result.phoneNumbers.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>📞 Phone Numbers</Text>
            {result.phoneNumbers.map((p, i) => (
              <Text key={i} style={styles.bullet}>{p}</Text>
            ))}
          </View>
        )}

        {/* Emails */}
        {result.emails.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>📧 Emails</Text>
            {result.emails.map((e, i) => (
              <Text key={i} style={styles.bullet}>{e}</Text>
            ))}
          </View>
        )}

        {/* Important Dates */}
        {result.importantDates.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>📅 Dates</Text>
            {result.importantDates.map((d, i) => (
              <Text key={i} style={styles.bullet}>{d}</Text>
            ))}
          </View>
        )}

        {/* Full Transcript (collapsed by default) */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>📝 Transcript</Text>
          <Text style={styles.transcriptText}>{result.transcript}</Text>
        </View>

        {/* Timing */}
        <View style={styles.timingRow}>
          <Text style={styles.timingText}>
            🎤 {result.audioDurationSec}s audio
          </Text>
          <Text style={styles.timingText}>
            ⚡ {result.transcriptionMs}ms transcribe
          </Text>
          <Text style={styles.timingText}>
            🧠 {result.summarizationMs}ms summarize
          </Text>
        </View>

        {/* Reset */}
        <TouchableOpacity style={styles.resetBtn} onPress={onReset}>
          <Text style={styles.resetBtnText}>Record Again</Text>
        </TouchableOpacity>
      </ScrollView>
    );
  };

  // ── Render ──────────────────────────────────────────────────

  return (
    <SafeAreaView style={styles.container}>
      {/* ═══════════════════════════════════════════════════════
           DOWNLOAD MODE — show video + progress
           ═══════════════════════════════════════════════════ */}
      {isDownloading && (
        <View style={styles.downloadContainer}>
          {/* Video Background */}
          <Video
            source={require('../../assets/demo.mp4')}
            style={StyleSheet.absoluteFill}
            resizeMode={ResizeMode.COVER}
            shouldPlay
            isLooping
            isMuted
          />

          {/* Overlay */}
          <View style={styles.downloadOverlay}>
            <Text style={styles.downloadTitle}>
              {modelDownloadState === ModelDownloadState.Checking
                ? 'Checking models...'
                : '🚀 Preparing Voice Agent'}
            </Text>
            <Text style={styles.downloadSubtitle}>
              One-time setup — ~740 MB download on first launch
            </Text>

            {/* Model Progress Cards */}
            {modelProgress.map((mp) => (
              <View key={mp.modelKey} style={styles.progressCard}>
                <View style={styles.progressHeader}>
                  <Text style={styles.progressName}>
                    {mp.modelKey === 'whisper'
                      ? `🎙 ${modelRunners.asr.model}`
                      : `🧠 ${modelRunners.llm.model}`}
                  </Text>
                  <Text style={styles.progressPercent}>{mp.percent}%</Text>
                </View>

                {/* Progress Bar */}
                <View style={styles.progressBarBg}>
                  <View
                    style={[
                      styles.progressBarFill,
                      { width: `${mp.percent}%` },
                    ]}
                  />
                </View>

                {/* Speed + ETA + Data */}
                <View style={styles.progressFooter}>
                  <Text style={styles.progressDetail}>
                    📥 {formatSpeed(mp.speedBps || 0)}
                  </Text>
                  <Text style={styles.progressDetail}>
                    {formatBytes(mp.bytesWritten)} / {formatBytes(mp.totalBytes)}
                  </Text>
                  <Text style={styles.progressDetail}>
                    ⏱ {formatETA(mp.etaSeconds || 0)}
                  </Text>
                </View>
              </View>
            ))}

            {/* Overall Progress */}
            {overallPercent > 0 && (
              <View style={styles.overallRow}>
                <Text style={styles.overallText}>
                  Overall progress: {overallPercent}%
                </Text>
              </View>
            )}
          </View>
        </View>
      )}

      {/* ═══════════════════════════════════════════════════════
           MAIN MODE — button + result + logs
           ═══════════════════════════════════════════════════ */}
      {!isDownloading && (
        <View style={styles.mainContainer}>
          {/* Top Bar — model runner info */}
          <View style={styles.topBar}>
            <Text style={styles.runnerInfo}>
              {modelRunners.asr.name} → {modelRunners.llm.name}
            </Text>
          </View>

          {/* Status message */}
          <Text style={styles.statusText}>{statusMessage}</Text>

          {/* ── Result Area ── */}
          {isComplete && renderResult()}

          {/* ── Record / Stop Button ── */}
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
                <TouchableOpacity
                  style={styles.recordBtn}
                  onPress={onRecordPress}
                  activeOpacity={0.8}
                >
                  <View style={styles.recordBtnInner} />
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* ── Log Viewer ── */}
          <View style={styles.logContainer}>
            <TouchableOpacity
              style={styles.logToggle}
              onPress={() => setShowLogs((v) => !v)}
            >
              <Text style={styles.logToggleText}>
                {showLogs ? '▼' : '▶'} Logs ({logs.length})
              </Text>
              <TouchableOpacity onPress={onClearLogs} style={styles.clearLogBtn}>
                <Text style={styles.clearLogText}>Clear</Text>
              </TouchableOpacity>
            </TouchableOpacity>

            {showLogs && (
              <View style={styles.logListWrapper}>
                {logs.length === 0 ? (
                  <Text style={styles.logEmpty}>
                    Waiting for activity...
                  </Text>
                ) : (
                  <FlatList
                    ref={logListRef}
                    data={logs}
                    keyExtractor={(item) => String(item.id)}
                    renderItem={renderLogItem}
                    style={styles.logList}
                    contentContainerStyle={styles.logListContent}
                    showsVerticalScrollIndicator={false}
                    initialNumToRender={20}
                    maxToRenderPerBatch={30}
                  />
                )}
              </View>
            )}
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

// ── Styles ─────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },

  // ── Download Mode ────────────────────────────────────────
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

  // ── Main Mode ────────────────────────────────────────────
  mainContainer: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  topBar: {
    alignItems: 'center',
    marginBottom: 4,
  },
  runnerInfo: {
    color: COLORS.textDim,
    fontSize: 11,
    fontFamily: 'monospace',
  },
  statusText: {
    color: COLORS.textDim,
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 16,
    minHeight: 20,
  },

  // ── Button Area ──────────────────────────────────────────
  buttonArea: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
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

  // ── Processing ───────────────────────────────────────────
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

  // ── Error ────────────────────────────────────────────────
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

  // ── Result ───────────────────────────────────────────────
  resultContainer: {
    flex: 1,
    marginBottom: 8,
  },
  resultContent: {
    paddingBottom: 20,
  },
  resultTitle: {
    color: COLORS.text,
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 24,
    marginBottom: 16,
  },
  section: {
    marginBottom: 14,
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
  transcriptText: {
    color: COLORS.textDim,
    fontSize: 12,
    lineHeight: 18,
    fontFamily: 'monospace',
  },
  timingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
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
    marginTop: 20,
  },
  resetBtnText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '700',
  },

  // ── Log Viewer ───────────────────────────────────────────
  logContainer: {
    maxHeight: 200,
    marginBottom: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  logToggle: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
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
  logListWrapper: {
    flex: 1,
  },
  logList: {
    flex: 1,
  },
  logListContent: {
    paddingBottom: 4,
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
    paddingVertical: 12,
  },
});
