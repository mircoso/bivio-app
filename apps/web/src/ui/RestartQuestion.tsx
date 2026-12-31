/**
 * Asks how to start the book again. When something is remembered from earlier games the reader
 * chooses whether to forget it too.
 */
import { useTranslation } from 'react-i18next';
import { Confirm } from './Confirm';

export interface Restart {
  /** A new game would start with something found before. */
  remembered: boolean;
  /** A new game that keeps what has been found. */
  onRestart: () => void;
  /** A new game with all of it forgotten. */
  onFromNothing: () => void;
}

export interface RestartQuestionProps extends Restart {
  /** The game has reached an ending: there is none in progress to lose, nor to go on reading. */
  ended?: boolean;
  onClose: () => void;
}

export function RestartQuestion(props: RestartQuestionProps) {
  const { remembered, ended = false, onRestart, onFromNothing, onClose } = props;
  const { t } = useTranslation();
  const answer = (act: () => void) => () => {
    onClose();
    act();
  };
  const keep = ended ? t('confirm.cancel') : undefined;
  if (!remembered) {
    return <Confirm keep={keep} onKeep={onClose} onYes={answer(onRestart)} />;
  }
  return (
    <Confirm
      body={t(ended ? 'confirm.bodyEnded' : 'confirm.bodyFound')}
      yes={t('confirm.fromNothing')}
      other={{ label: t('confirm.keepFound'), onPress: answer(onRestart) }}
      keep={keep}
      onKeep={onClose}
      onYes={answer(onFromNothing)}
    />
  );
}
