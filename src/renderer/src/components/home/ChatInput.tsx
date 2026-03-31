import { useEffect } from 'react';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { PlainTextPlugin } from '@lexical/react/LexicalPlainTextPlugin';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  KEY_ENTER_COMMAND,
  COMMAND_PRIORITY_HIGH,
  type EditorState
} from 'lexical';
import { Globe, Paperclip, ArrowUp, MessageSquare, ChevronDown } from 'lucide-react';
import './ChatInput.css';

function AutoFocusPlugin() {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    editor.focus();
  }, [editor]);
  return null;
}

function EnterKeyPlugin({ onSubmit }: { onSubmit: () => void }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    return editor.registerCommand(
      KEY_ENTER_COMMAND,
      (event: KeyboardEvent | null) => {
        if (event && !event.shiftKey) {
          event.preventDefault();
          onSubmit();
          return true;
        }
        return false;
      },
      COMMAND_PRIORITY_HIGH
    );
  }, [editor, onSubmit]);
  return null;
}

type ChatInputProps = {
  onSubmit?: (text: string) => void;
};

const theme = {
  paragraph: 'chat-input-paragraph'
};

function onError(error: Error) {
  console.error('Lexical error:', error);
}

export default function ChatInput({ onSubmit }: ChatInputProps) {
  const initialConfig = {
    namespace: 'DoiyChatInput',
    theme,
    onError
  };

  const handleChange = (_editorState: EditorState) => {
    // Can be used for tracking state
  };

  const handleSubmit = () => {
    onSubmit?.('');
  };

  return (
    <div className="chat-input-container">
      <LexicalComposer initialConfig={initialConfig}>
        <div className="chat-input-editor-wrapper">
          <PlainTextPlugin
            contentEditable={
              <ContentEditable className="chat-input-editable" />
            }
            placeholder={
              <div className="chat-input-placeholder">有问题尽管问 DOIY</div>
            }
            ErrorBoundary={({ children }) => <>{children}</>}
          />
          <HistoryPlugin />
          <AutoFocusPlugin />
          <OnChangePlugin onChange={handleChange} />
          <EnterKeyPlugin onSubmit={handleSubmit} />
        </div>
      </LexicalComposer>

      <div className="chat-input-toolbar">
        <div className="chat-input-toolbar-left">
          <button type="button" className="toolbar-chip">
            <MessageSquare size={14} strokeWidth={1.8} />
            <span>对话模式</span>
            <ChevronDown size={12} strokeWidth={1.8} />
          </button>
          <button type="button" className="toolbar-chip">
            <Globe size={14} strokeWidth={1.8} />
            <span>DS 快速</span>
            <ChevronDown size={12} strokeWidth={1.8} />
          </button>
          <button type="button" className="toolbar-chip toolbar-chip-icon">
            @
          </button>
        </div>

        <div className="chat-input-toolbar-right">
          <button type="button" className="toolbar-icon-btn" aria-label="附件">
            <Paperclip size={16} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className="toolbar-send-btn"
            onClick={handleSubmit}
            aria-label="发送"
          >
            <ArrowUp size={16} strokeWidth={2.2} />
          </button>
        </div>
      </div>
    </div>
  );
}
