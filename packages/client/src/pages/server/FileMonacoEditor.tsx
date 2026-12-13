import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker';
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';

self.MonacoEnvironment = {
  getWorker(_workerId, label) {
    switch (label) {
      case 'json':
        return new jsonWorker();
      case 'css':
      case 'scss':
      case 'less':
        return new cssWorker();
      case 'html':
      case 'handlebars':
      case 'razor':
        return new htmlWorker();
      case 'typescript':
      case 'javascript':
        return new tsWorker();
      default:
        return new editorWorker();
    }
  },
};

loader.config({ monaco });

type FileMonacoEditorProps = {
  language: string;
  isDark: boolean;
  content: string;
  onChange: (content: string) => void;
};

export default function FileMonacoEditor({ language, isDark, content, onChange }: FileMonacoEditorProps) {
  return (
    <Editor
      height="70vh"
      defaultLanguage={language}
      language={language}
      theme={isDark ? 'vs-dark' : 'vs-light'}
      value={content}
      onChange={(value) => onChange(value ?? '')}
      options={{
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        fontLigatures: true,
        wordWrap: 'on',
        automaticLayout: true,
        bracketPairColorization: { enabled: true },
        renderWhitespace: 'selection',
        stickyScroll: { enabled: true },
        suggestOnTriggerCharacters: true,
        quickSuggestions: {
          other: true,
          comments: true,
          strings: true,
        },
        acceptSuggestionOnCommitCharacter: true,
        tabCompletion: 'on',
      }}
    />
  );
}
