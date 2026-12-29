// Une seule exécution en cours par clé : un deuxième appelant rejoint la promesse
// déjà lancée. La clé n'est libérée que par SA propre exécution, pour qu'une
// fin tardive n'efface pas une exécution plus récente.
export function singleFlight<K, V>(run: (key: K) => Promise<V>): (key: K) => Promise<V> {
  const running = new Map<K, Promise<V>>()
  return (key: K): Promise<V> => {
    const cur = running.get(key)
    if (cur) return cur
    const p: Promise<V> = run(key).finally(() => {
      if (running.get(key) === p) running.delete(key)
    })
    running.set(key, p)
    return p
  }
}
