export interface PublicUser {
  id: string
  username: string
  createdAt: string
}

export interface Pin {
  id: string
  title: string | null
  thumbPath: string
  width: number
  height: number
  kind: "IMAGE" | "GIF" | "VIDEO"
  isSensitive: boolean
  createdAt: string
  author: { id: string; username: string }
  repinOf?: { id: string; author: { username: string } } | null
  likes?: number
  tags?: { slug: string; label: string }[]
}

export interface FeedResponse {
  pins: Pin[]
  nextCursor: string | null
}

export interface AuthResponse {
  token: string
  user: PublicUser
  mnemonic?: string
}
