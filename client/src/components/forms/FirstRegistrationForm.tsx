import { validateUserName } from '@DAL/server-requests/users';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import { Box, Grid, IconButton, InputAdornment, MenuItem, TextField } from '@mui/material';
import { getFormErrorMessage } from '@utils/commonFunctions';
import { MAX_PASSWORD_BYTES, MIN_PASSWORD_LENGTH } from '@utils/password';
import { useState } from 'react';
import {
    FieldErrors,
    FieldValues,
    UseFormGetValues,
    UseFormHandleSubmit,
    UseFormRegister,
    UseFormSetError,
    UseFormSetValue,
} from 'react-hook-form';
import { NewUserInfoType } from '../../models/AppModels';
import { FormButton, FormContainer, NoteText, StyledContainer } from './CommonFormStyles.s';

/*
const genderOptions = [
    { label: 'Male', value: 'male' },
    { label: 'Female', value: 'female' },
    { label: 'Other', value: 'other' },
    { label: 'Prefer Not To Say', value: 'prefer not to say' },
];
*/

interface FirstRegisterFormProps {
    setPage: (page: number) => void;
    register: UseFormRegister<FieldValues>;
    errors: FieldErrors;
    experimentId: string;
    getValues: UseFormGetValues<FieldValues>;
    setError: UseFormSetError<FieldValues>;
    handleSubmit: UseFormHandleSubmit<FieldValues, undefined>;
    setValue: UseFormSetValue<FieldValues>;
    onSubmit: (data) => void;
    buttonLabel: string;
    askPassword: boolean;
}

export const FirstRegisterForm: React.FC<FirstRegisterFormProps> = ({
    register,
    errors,
    buttonLabel,
    experimentId,
    getValues,
    setError,
    handleSubmit,
    onSubmit,
    setValue,
    askPassword,
}) => {
    const [showPassword, setShowPassword] = useState(false);

    const handleContinue = async (data: NewUserInfoType) => {
        try {
            const username = getValues('username');
            await validateUserName(username, experimentId);
            onSubmit(data);
        } catch (error) {
            setError('username', {
                type: 'manual',
                message: 'User name already exists',
            });
        }
    };

    return (
        <StyledContainer>
            <FormContainer container spacing={2}>
                <Grid item xs={12} style={{ paddingTop: 0 }}>
                    <NoteText>Fields marked with a '*' are mandatory.</NoteText>
                    <TextField
                        size="small"
                        error={Boolean(errors.username)}
                        helperText={getFormErrorMessage(errors.username)}
                        required
                        fullWidth
                        {...register('username', { required: 'Please fill necessary field' })}
                        label="User Name"
                        id="username"
                        autoComplete="username"
                    />
                </Grid>
                {askPassword && (
                    <Grid item xs={12}>
                        <TextField
                            size="small"
                            error={Boolean(errors.password)}
                            helperText={
                                getFormErrorMessage(errors.password) || `At least ${MIN_PASSWORD_LENGTH} characters`
                            }
                            required
                            fullWidth
                            {...register('password', {
                                required: 'Please fill necessary field',
                                minLength: {
                                    value: MIN_PASSWORD_LENGTH,
                                    message: `At least ${MIN_PASSWORD_LENGTH} characters`,
                                },
                                validate: (value) =>
                                    new TextEncoder().encode(value).length <= MAX_PASSWORD_BYTES ||
                                    'This password is too long',
                            })}
                            label="Password"
                            id="password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            InputProps={{
                                endAdornment: (
                                    <InputAdornment position="end">
                                        <IconButton
                                            edge="end"
                                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                                            onClick={() => setShowPassword((shown) => !shown)}
                                        >
                                            {showPassword ? <VisibilityOff /> : <Visibility />}
                                        </IconButton>
                                    </InputAdornment>
                                ),
                            }}
                        />
                    </Grid>
                )}
                
                {/*
                <Grid item xs={6}>
                    <TextField
                        type="number"
                        size="small"
                        error={Boolean(errors.age)}
                        helperText={getFormErrorMessage(errors.age)}
                        required
                        fullWidth
                        {...register('age', {
                            required: 'Please fill necessary field',
                            min: { value: 18, message: 'Age must be above 18' },
                            max: { value: 200, message: 'Age must be below 200' },
                        })}
                        onChange={(e) => {
                            setValue('age', e.target.value, { shouldValidate: true });
                        }}
                        label="Age"
                        id="age"
                        InputProps={{ inputProps: { min: 18, max: 200 } }}
                    />
                </Grid>
                <Grid item xs={6}>
                    <TextField
                        select
                        size="small"
                        error={Boolean(errors.gender)}
                        helperText={getFormErrorMessage(errors.gender)}
                        required
                        fullWidth
                        {...register('gender', { required: 'Please fill necessary field' })}
                        label="Gender"
                        id="gender"
                        onChange={(e) => {
                            setValue('gender', e.target.value, { shouldValidate: true });
                        }}
                        defaultValue={getValues('gender') || ''}
                    >
                        {genderOptions.map((option) => (
                            <MenuItem key={option.value} value={option.value}>
                                {option.label}
                            </MenuItem>
                        ))}
                    </TextField>
                </Grid>
                */}
            </FormContainer>
            <Box display={'flex'} justifyContent={'center'}>
                <FormButton type="submit" onClick={handleSubmit(handleContinue)}>
                    {buttonLabel}
                </FormButton>
            </Box>
        </StyledContainer>
    );
};
