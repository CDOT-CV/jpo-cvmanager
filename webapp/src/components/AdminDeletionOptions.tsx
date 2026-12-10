export const Options = (
  deleteTitle: string,
  deleteMessage: string,
  buttons: {
    label: string
    onClick: () => void
  }[],
  childrenElement: () => JSX.Element = () => <div />
) => {
  return {
    title: deleteTitle,
    message: deleteMessage,
    buttons: buttons,
    childrenElement,
    closeOnEscape: true,
    closeOnClickOutside: true,
    keyCodeForClose: [8, 32],
    willUnmount: () => {},
    afterClose: () => {},
    onClickOutside: () => {},
    onKeypressEscape: () => {},
  }
}
