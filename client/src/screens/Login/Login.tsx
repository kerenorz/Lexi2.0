// Login.tsx
import { getExperimentFeatures } from '@DAL/server-requests/experiments';
import { LoginForm } from '@components/forms/LoginForm';
import { RegisterForm } from '@components/forms/RegisterForm';
import useEffectAsync from '@hooks/useEffectAsync';
import { useExperimentId } from '@hooks/useExperimentId';
import { Box, CircularProgress, useMediaQuery } from '@mui/material';
import theme from '@root/Theme';
import React, { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { DividerButtonsContainer, FormSide, FormTypeButton, MainContainer } from './Login.s';

const Login: React.FC = () => {
    const location = useLocation();
    const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
    const [firstPathSegment] = location.pathname.split('/').slice(1);
    const isAdminPage = firstPathSegment === 'admin';
    const [isSignUp, setIsSignUp] = useState(!isAdminPage);
    const [showFormTypeButtons, setShowFormTypeButtons] = useState(true);
    const experimentId = useExperimentId();
    // Null until known, so that a sign-up form doesn't flash in a study that has none.
    const [signInOnly, setSignInOnly] = useState<boolean | null>(isAdminPage ? false : null);

    useEffectAsync(async () => {
        if (isAdminPage) return;
        try {
            setSignInOnly(Boolean((await getExperimentFeatures(experimentId))?.signInOnly));
        } catch {
            setSignInOnly(false);
        }
    }, [experimentId]);

    if (signInOnly === null) {
        return (
            <MainContainer>
                <CircularProgress size={80} />
            </MainContainer>
        );
    }

    return (
        <MainContainer>
            <FormSide elevation={4} isMobile={isMobile}>
                {showFormTypeButtons && (
                    <DividerButtonsContainer>
                        {!isAdminPage && !signInOnly && (
                            <FormTypeButton variant="text" onClick={() => setIsSignUp(true)} isSignUp={isSignUp}>
                                First Time
                            </FormTypeButton>
                        )}
                        <FormTypeButton variant="text" onClick={() => setIsSignUp(false)} isSignUp={!isSignUp || signInOnly}>
                            {!isAdminPage && !signInOnly ? 'Not First Time?' : 'Sign In'}
                        </FormTypeButton>
                    </DividerButtonsContainer>
                )}
                <Box style={{ flex: '1 1 auto' }}>
                    {isSignUp && !signInOnly ? (
                        <RegisterForm
                            experimentId={experimentId}
                            setShowFormTypeButtons={setShowFormTypeButtons}
                        />
                    ) : (
                        <LoginForm isAdminPage={isAdminPage} experimentId={experimentId} signInOnly={signInOnly} />
                    )}
                </Box>
            </FormSide>
        </MainContainer>
    );
};

export default Login;
