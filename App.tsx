import React, { useEffect, useCallback } from 'react';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';

import RecordScreen from './src/screens/RecordScreen';
import { useVoicePipeline } from './src/hooks/useVoicePipeline';

SplashScreen.preventAutoHideAsync();

export default function App() {
  const {
    state: pipelineState,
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
    initializeModels,
    setAsrModel,
    setLlmModel,
    beginRecording,
    finishRecording,
    reset,
    clearError,
    clearLogs,
  } = useVoicePipeline();

  useEffect(() => {
    SplashScreen.hideAsync();
    initializeModels().catch((err: any) =>
      console.error('Model init failed:', err),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAsrModel, selectedLlmModel]);

  const handleRecordPress = useCallback(() => {
    beginRecording().catch(console.error);
  }, [beginRecording]);

  const handleStopPress = useCallback(() => {
    finishRecording().catch(console.error);
  }, [finishRecording]);

  const handleRetryDownload = useCallback(() => {
    initializeModels().catch(console.error);
  }, [initializeModels]);

  const handleSetAsrModel = useCallback((model: typeof selectedAsrModel) => {
    setAsrModel(model);
  }, [setAsrModel]);

  const handleSetLlmModel = useCallback((model: typeof selectedLlmModel) => {
    setLlmModel(model);
  }, [setLlmModel]);

  return (
    <>
      <StatusBar style="light" />
      <RecordScreen
        pipelineState={pipelineState}
        modelDownloadState={modelDownloadState}
        modelProgress={modelProgress}
        result={result}
        error={error}
        statusMessage={statusMessage}
        logs={logs}
        modelRunners={modelRunners}
        selectedAsrModel={selectedAsrModel}
        selectedLlmModel={selectedLlmModel}
        asrModelChoices={asrModelChoices}
        llmModelChoices={llmModelChoices}
        onRecordPress={handleRecordPress}
        onStopPress={handleStopPress}
        onReset={reset}
        onClearError={clearError}
        onRetryDownload={handleRetryDownload}
        onClearLogs={clearLogs}
        onSetAsrModel={handleSetAsrModel}
        onSetLlmModel={handleSetLlmModel}
      />
    </>
  );
}
