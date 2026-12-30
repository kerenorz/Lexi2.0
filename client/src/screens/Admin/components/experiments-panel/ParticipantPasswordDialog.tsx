// Gives a participant a new password: for someone who forgot it, or never had one. Shown once.
import { extractError } from '@DAL/extractError';
import { setParticipantPassword } from '@DAL/server-requests/users';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import {
    Alert,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Stack,
    TextField,
    Typography,
} from '@mui/material';
import { generatePassword, MIN_PASSWORD_LENGTH } from '@root/utils/password';
import { useState } from 'react';

interface ParticipantPasswordDialogProps {
    experimentId: string;
    experimentTitle: string;
    onClose: () => void;
}

// Mounted only while open, so nothing typed is left for the next time.
export const ParticipantPasswordDialog = ({
    experimentId,
    experimentTitle,
    onClose,
}: ParticipantPasswordDialogProps) => {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [saved, setSaved] = useState<{ username: string; password: string } | null>(null);
    const [copied, setCopied] = useState(false);

    const tooShort = password.length > 0 && password.length < MIN_PASSWORD_LENGTH;
    const canSave = !saving && Boolean(username.trim()) && password.length >= MIN_PASSWORD_LENGTH;

    const save = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!canSave) return;
        setSaving(true);
        setError(null);
        try {
            setSaved({ username: await setParticipantPassword(experimentId, username, password), password });
        } catch (err) {
            setError(extractError(err, 'The password was not saved. Please try again.').message);
        } finally {
            setSaving(false);
        }
    };

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(saved.password);
            setCopied(true);
        } catch {
            // No clipboard access; the password can still be selected on screen.
            setCopied(false);
        }
    };

    return (
        <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
            <DialogTitle>Reset a participant&apos;s password</DialogTitle>
            {saved ? (
                <>
                    <DialogContent>
                        <DialogContentText sx={{ mb: 2 }}>
                            Saved. Give {saved.username} this password. It will not be shown again.
                        </DialogContentText>
                        <Box
                            display="flex"
                            alignItems="center"
                            gap={1}
                            sx={{ p: 1.5, bgcolor: 'action.hover', borderRadius: 1 }}
                        >
                            <Typography
                                sx={{ fontFamily: 'monospace', fontSize: '1.1rem', flexGrow: 1, wordBreak: 'break-all' }}
                            >
                                {saved.password}
                            </Typography>
                            <Button size="small" startIcon={<ContentCopyIcon />} onClick={copy}>
                                {copied ? 'Copied' : 'Copy'}
                            </Button>
                        </Box>
                    </DialogContent>
                    <DialogActions>
                        <Button variant="contained" onClick={onClose}>
                            Done
                        </Button>
                    </DialogActions>
                </>
            ) : (
                <form onSubmit={save}>
                    <DialogContent>
                        <DialogContentText sx={{ mb: 2 }}>
                            For a participant in “{experimentTitle}” who forgot their password. The old password stops
                            working.
                        </DialogContentText>
                        <TextField
                            label="Participant's username"
                            size="small"
                            autoComplete="off"
                            autoFocus
                            fullWidth
                            value={username}
                            onChange={(event) => setUsername(event.target.value)}
                            sx={{ mb: 2 }}
                        />
                        <Stack direction="row" spacing={1} alignItems="flex-start">
                            {/* Unmasked: it has to be read to be handed over. */}
                            <TextField
                                label="New password"
                                size="small"
                                autoComplete="off"
                                fullWidth
                                value={password}
                                onChange={(event) => setPassword(event.target.value)}
                                error={tooShort}
                                helperText={`At least ${MIN_PASSWORD_LENGTH} characters`}
                                inputProps={{ spellCheck: false, style: { fontFamily: 'monospace' } }}
                            />
                            <Button sx={{ mt: 0.5, flexShrink: 0 }} onClick={() => setPassword(generatePassword(10))}>
                                Generate
                            </Button>
                        </Stack>
                        {error && (
                            <Alert severity="error" sx={{ mt: 2 }}>
                                {error}
                            </Alert>
                        )}
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={onClose}>Cancel</Button>
                        <Button type="submit" variant="contained" disabled={!canSave}>
                            Save
                        </Button>
                    </DialogActions>
                </form>
            )}
        </Dialog>
    );
};
